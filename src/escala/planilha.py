"""CSV: o modelo de importação da equipe, a leitura dele e a escala pronta para baixar."""

from __future__ import annotations

import csv
import io
import re
import unicodedata
import uuid
from datetime import date, datetime

from .modelos import DIAS_DA_SEMANA, Atribuicoes, Plano

COLUNAS = (
    "nome",
    "funcao",
    "carga_horaria_semanal",
    "turnos",
    "dias_indisponiveis",
    "ausencias",
    "validade_documento",
)
OBRIGATORIAS = ("nome", "funcao")
EXEMPLOS = (
    ("Ana Souza", "Atendimento", "42", "", "", "", ""),
    ("Bruno Lima", "Atendimento | Caixa", "40", "Manhã | Tarde", "dom", "", ""),
    ("Carla Dias", "Motorista", "42", "Noite", "", "10/02/2027 a 20/02/2027 | 05/03/2027", "15/09/2027"),
)


class ErroNoArquivo(ValueError):
    """O arquivo inteiro não pode ser lido."""


def _simples(texto: str) -> str:
    """'Função ' -> 'funcao', para o cabeçalho e os nomes de turno não dependerem de acento nem de caixa."""
    sem_acento = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", sem_acento.lower()).strip("_")


def _seguro(valor: object) -> str:
    """Texto que começa com = + - @ vira fórmula no Excel. O apóstrofo impede."""
    texto = str(valor)
    return f"'{texto}" if texto[:1] in ("=", "+", "-", "@", "\t", "\r") else texto


def _escrever(linhas) -> str:
    saida = io.StringIO()
    csv.writer(saida, delimiter=";", lineterminator="\r\n").writerows([[_seguro(c) for c in linha] for linha in linhas])
    return "\ufeff" + saida.getvalue()  # com a marca, o Excel abre os acentos certos


def modelo(turnos: list[str]) -> str:
    """O modelo cita os turnos do plano aberto, para importar sem erro do jeito que veio."""
    citados = {"Manhã | Tarde": " | ".join(turnos[:2]), "Noite": "".join(turnos[-1:])}
    return _escrever([COLUNAS, *([citados.get(c, c) for c in linha] for linha in EXEMPLOS)])


def _partes(texto: str) -> list[str]:
    return [p.strip() for p in re.split(r"[|,]", texto) if p.strip()]


def _data(texto: str) -> date:
    for formato in ("%d/%m/%Y", "%Y-%m-%d", "%d/%m/%y"):
        try:
            return datetime.strptime(texto.strip(), formato).date()
        except ValueError:
            continue
    raise ValueError(f"“{texto}” não é uma data. Use dia/mês/ano, como 15/09/2027.")


def _carga(texto: str) -> float:
    achado = re.fullmatch(r"(\d{1,2})(?:[.,](\d+))?\s*(?:h|hs|horas)?", texto.strip().lower())
    horas = float(f"{achado[1]}.{achado[2] or 0}") if achado else 0
    if not 0 < horas <= 60:
        raise ValueError(f"“{texto}” não é uma carga semanal. Use só as horas, como 42.")
    return horas


def _ausencia(texto: str) -> dict:
    pontas = re.split(r"\s+(?:a|até|ate)\s+", texto.strip())
    if len(pontas) > 2:
        raise ValueError(f"“{texto}” não é um período. Use 10/02/2027 a 20/02/2027.")
    de, ate = _data(pontas[0]), _data(pontas[-1])
    if ate < de:
        raise ValueError(f"“{texto}” termina antes de começar.")
    return {"de": de, "ate": ate, "motivo": ""}


def _ler_dias(texto: str) -> list[str]:
    dias = []
    for parte in _partes(texto):
        dia = _simples(parte)[:3]
        if dia not in DIAS_DA_SEMANA:
            raise ValueError(f"“{parte}” não é um dia da semana. Use seg, ter, qua, qui, sex, sab ou dom.")
        dias.append(dia)
    return list(dict.fromkeys(dias))


def _ler_turnos(texto: str, turnos: dict[str, str]) -> list[str] | None:
    ids = []
    for parte in _partes(texto):
        if _simples(parte) not in turnos:
            raise ValueError(f"O turno “{parte}” não existe neste plano. Crie o turno antes, ou deixe vazio.")
        ids.append(turnos[_simples(parte)])
    return list(dict.fromkeys(ids)) or None


def _decodificar(bruto: bytes) -> str:
    try:
        return bruto.decode("utf-8-sig")
    except UnicodeDecodeError:
        return bruto.decode("cp1252", errors="replace")  # o Excel antigo do Windows salva assim


def importar(bruto: bytes, turnos: dict[str, str]) -> dict:
    """`turnos` é nome -> id. Linha com erro fica de fora e volta com o motivo; as boas entram."""
    texto = _decodificar(bruto).strip()
    if not texto:
        raise ErroNoArquivo("O arquivo está vazio.")
    if texto.startswith("PK"):
        raise ErroNoArquivo("Isto é um arquivo do Excel. Abra, use Salvar como e escolha CSV.")
    cabecalho = texto.splitlines()[0]
    separador = max(";\t,", key=cabecalho.count)
    linhas = list(csv.reader(io.StringIO(texto), delimiter=separador))
    colunas = [_simples(c) for c in linhas[0]]
    faltando = [c for c in OBRIGATORIAS if c not in colunas]
    if faltando:
        raise ErroNoArquivo(
            f"Falta a coluna {' e '.join(faltando)} na primeira linha. Baixe o modelo e cole seus dados nele."
        )

    por_nome = {_simples(nome): id_ for nome, id_ in turnos.items()}
    leitores = {
        "carga_horaria_semanal": ("carga_semanal", _carga),
        "turnos": ("turnos", lambda t: _ler_turnos(t, por_nome)),
        "dias_indisponiveis": ("dias_indisponiveis", _ler_dias),
        "ausencias": ("ausencias", lambda t: [_ausencia(p) for p in _partes(t)]),
        "validade_documento": ("validade_documento", _data),
    }
    pessoas, erros, vistos = [], [], set()
    for numero, linha in enumerate(linhas[1:], start=2):
        campos = {c: v.strip().removeprefix("'") for c, v in zip(colunas, linha, strict=False)}
        if not any(campos.values()):
            continue
        antes = len(erros)

        def erro(coluna: str, mensagem: str, n=numero) -> None:
            erros.append({"linha": n, "coluna": coluna, "mensagem": mensagem})

        nome, funcoes = campos["nome"][:80], [f[:80] for f in _partes(campos.get("funcao", ""))]
        if not nome:
            erro("nome", "O nome está vazio.")
        elif _simples(nome) in vistos:
            erro("nome", f"{nome} aparece mais de uma vez no arquivo.")
        vistos.add(_simples(nome))
        if not funcoes:
            erro("funcao", "A função está vazia.")
        pessoa = {
            "id": uuid.uuid4().hex[:10],
            "nome": nome,
            "funcoes": list(dict.fromkeys(funcoes)),
            "carga_semanal": 42,
            "turnos": None,
            "dias_indisponiveis": [],
            "ausencias": [],
            "validade_documento": None,
        }
        for coluna, (campo, ler) in leitores.items():
            if valor := campos.get(coluna):
                try:
                    pessoa[campo] = ler(valor)
                except ValueError as e:
                    erro(coluna, str(e))
        if len(erros) == antes:
            pessoas.append(pessoa)
    if not pessoas and not erros:
        raise ErroNoArquivo("O arquivo só tem o cabeçalho. Preencha uma pessoa por linha.")
    return {
        "pessoas": pessoas,
        "erros": erros,
        "colunas_ignoradas": [c for c in colunas if c and c not in COLUNAS],
    }


def exportar(plano: Plano, escala: Atribuicoes, faltas: list[dict]) -> str:
    """Uma linha por pessoa e dia, com folga e ausência escritas."""
    linhas = [("data", "dia", "pessoa", "funcao", "situacao", "turno", "inicio", "fim", "intervalo_min")]
    for d in plano.calendario:
        comeco = (d.strftime("%d/%m/%Y"), DIAS_DA_SEMANA[d.weekday()])
        for p in plano.pessoas:
            posto = escala.get(p.id, {}).get(d)
            if posto and posto.turno in plano.turno:
                t = plano.turno[posto.turno]
                linhas.append((*comeco, p.nome, posto.funcao, "trabalha", t.nome, t.inicio, t.fim, t.intervalo))
            else:
                motivo = p.impedimento(d) or "folga"
                linhas.append((*comeco, p.nome, " | ".join(p.funcoes), motivo, "", "", "", ""))
        for f in (f for f in faltas if f["data"] == d):
            t = plano.turno[f["turno"]]
            vazio = f"FALTAM {f['faltam']}" if f["faltam"] > 1 else "FALTA 1"
            linhas.append((*comeco, vazio, f["funcao"], "sem ninguém", t.nome, t.inicio, t.fim, t.intervalo))
    return _escrever(linhas)
