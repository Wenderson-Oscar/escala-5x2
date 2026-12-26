"""Quem entra e o que cada um vê. O gestor edita tudo; o colaborador só recebe a própria escala."""

from __future__ import annotations

import argparse
import getpass
import gzip
import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
import time
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import AfterValidator, BaseModel, Field, TypeAdapter, ValidationError

from . import banco
from .auditoria import conferir
from .modelos import Atribuicoes, Plano

rotas = APIRouter(prefix="/api")
BISCOITO = "escala_sessao"
UM_DIA = 86400
DURA_SESSAO, DURA_CONVITE = 30 * UM_DIA, 7 * UM_DIA
TENTATIVAS, ESPERA = 5, 60
# O que não pede conta de gestor. Todo o resto de /api pede.
LIVRES = {"saude", "sessao", "conta-inicial", "entrar", "sair", "convite", "convite/aceitar"}
DE_QUALQUER_CONTA = {"minha-escala", "senha"}

POSTOS = TypeAdapter(Atribuicoes)
Papel = Literal["gestor", "colaborador"]
Id = Annotated[str, Field(min_length=1, max_length=40)]
Texto = Annotated[str, AfterValidator(str.strip), Field(max_length=120)]
Senha = Annotated[str, Field(max_length=200)]


class Recusa(Exception):
    def __init__(self, texto: str, codigo: int = 422):
        self.texto, self.codigo = texto, codigo


# --- senhas e chaves ----------------------------------------------------------


def _embaralhar(senha: str, sal: bytes) -> bytes:
    return hashlib.scrypt(senha.encode(), salt=sal, n=2**15, r=8, p=1, maxmem=2**26)


def _guardar_senha(senha: str) -> str:
    if len(senha) < 8:
        raise Recusa("A senha precisa ter pelo menos 8 caracteres.")
    sal = secrets.token_bytes(16)
    return f"{sal.hex()}:{_embaralhar(senha, sal).hex()}"


def _senha_certa(senha: str, guardada: str) -> bool:
    sal, resumo = guardada.split(":")
    return hmac.compare_digest(_embaralhar(senha, bytes.fromhex(sal)), bytes.fromhex(resumo))


NINGUEM = f"{'00' * 16}:{'00' * 64}"
_falhas: dict[str, tuple[int, float]] = {}
_trava = threading.Lock()


def _contar_tentativa(quem: str) -> None:
    """Conta antes de conferir, para muitas tentativas ao mesmo tempo não passarem juntas."""
    agora = time.monotonic()
    with _trava:
        for k in [k for k, (_, ate) in _falhas.items() if ate < agora]:
            del _falhas[k]
        vezes, ate = _falhas.get(quem, (0, 0.0))
        if vezes >= TENTATIVAS:
            raise Recusa(f"Muitas tentativas. Espere {round(ate - agora) + 1} segundos.", 429)
        _falhas[quem] = (vezes + 1, agora + ESPERA)


def _de_onde(request: Request, login: str) -> str:
    """Quem erra a senha de outro, de outro lugar, não tranca o dono da conta."""
    return f"{request.client.host if request.client else ''} {login.lower()}"


def _resumo(chave: str) -> str:
    return hashlib.sha256(chave.encode()).hexdigest()


def _login(texto: str) -> str:
    if len(texto) < 3 or any(c.isspace() for c in texto):
        raise Recusa("O usuário precisa ter pelo menos 3 caracteres, sem espaço. Pode ser o e-mail.")
    return texto


def _nova_conta(
    c: sqlite3.Connection, login: str, nome: str, senha: str, papel: Papel, equipe=None, pessoa=None
) -> str:
    conta = secrets.token_hex(8)
    try:
        c.execute(
            "insert into contas (id, login, nome, senha, papel, equipe, pessoa) values (?, ?, ?, ?, ?, ?, ?)",
            (conta, _login(login), nome or login, _guardar_senha(senha), papel, equipe, pessoa),
        )
    except sqlite3.IntegrityError:
        raise Recusa("Já existe uma conta com este usuário. Escolha outro.") from None
    return conta


# --- sessão -------------------------------------------------------------------


def _quem(c: sqlite3.Connection, request: Request) -> sqlite3.Row | None:
    chave = request.cookies.get(BISCOITO)
    if not chave:
        return None
    return c.execute(
        "select contas.* from sessoes join contas on contas.id = conta where chave = ? and vence > ?",
        (_resumo(chave), time.time()),
    ).fetchone()


def _tem_conta(c: sqlite3.Connection) -> bool:
    return c.execute("select 1 from contas limit 1").fetchone() is not None


def barrar(request: Request) -> JSONResponse | None:
    """Roda antes de cada pedido. Enquanto ninguém criou conta, o programa é livre como na demonstração."""
    caminho = request.url.path
    if not caminho.startswith("/api/"):
        return None
    if request.method != "GET" and request.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
        return JSONResponse({"erro": "Este pedido veio de outro site."}, 403)
    parte = caminho.removeprefix("/api/")
    if banco.caminho() is None or parte in LIVRES:
        return None
    with banco.abrir() as c:
        eu = _quem(c, request)
        if eu is None:
            return JSONResponse({"erro": "Entre na sua conta para continuar."}, 401) if _tem_conta(c) else None
    if eu["papel"] == "gestor" or parte in DE_QUALQUER_CONTA:
        request.state.eu = dict(eu)
        return None
    return JSONResponse({"erro": "Só o gestor pode fazer isto."}, 403)


def _eu(request: Request) -> dict:
    eu = getattr(request.state, "eu", None)
    if eu is None:
        raise Recusa("Entre na sua conta para continuar.", 401)
    return eu


def _entrou(c: sqlite3.Connection, request: Request, conta: str) -> Response:
    chave = secrets.token_urlsafe(32)
    c.execute("delete from sessoes where vence < ?", (time.time(),))
    c.execute("insert into sessoes values (?, ?, ?)", (_resumo(chave), conta, time.time() + DURA_SESSAO))
    resposta = JSONResponse({"ok": True})
    seguro = "https" in (request.url.scheme, request.headers.get("x-forwarded-proto"))
    resposta.set_cookie(BISCOITO, chave, max_age=DURA_SESSAO, httponly=True, samesite="strict", secure=seguro)
    return resposta


@rotas.get("/sessao")
def sessao(request: Request) -> dict:
    """`contas` diz se este servidor guarda contas; `primeira`, se ainda falta criar a do gestor."""
    if banco.caminho() is None:
        return {"contas": False, "primeira": False, "eu": None}
    with banco.abrir() as c:
        eu = _quem(c, request)
        return {
            "contas": True,
            "primeira": not _tem_conta(c),
            "eu": eu and {k: eu[k] for k in ("id", "nome", "login", "papel")},
        }


class NovaConta(BaseModel):
    nome: Texto
    login: Texto
    senha: Senha


@rotas.post("/conta-inicial")
def conta_inicial(pedido: NovaConta, request: Request) -> Response:
    with banco.abrir() as c:
        if _tem_conta(c):
            raise Recusa("Este servidor já tem um gestor. Peça um convite a ele.", 409)
        return _entrou(c, request, _nova_conta(c, pedido.login, pedido.nome, pedido.senha, "gestor"))


class Entrada(BaseModel):
    login: Texto
    senha: Senha


@rotas.post("/entrar")
def entrar(pedido: Entrada, request: Request) -> Response:
    quem = _de_onde(request, pedido.login)
    _contar_tentativa(quem)
    with banco.abrir() as c:
        conta = c.execute("select id, senha from contas where login = ?", (pedido.login,)).fetchone()
    # Sem conta, confere contra ninguém: a demora não conta quais usuários existem.
    if not _senha_certa(pedido.senha, conta["senha"] if conta else NINGUEM) or not conta:
        raise Recusa("Usuário ou senha não conferem.", 401)
    with _trava:
        _falhas.pop(quem, None)
    with banco.abrir() as c:
        return _entrou(c, request, conta["id"])


@rotas.post("/sair")
def sair(request: Request) -> Response:
    if banco.caminho() and (chave := request.cookies.get(BISCOITO)):
        with banco.abrir() as c:
            c.execute("delete from sessoes where chave = ?", (_resumo(chave),))
    resposta = JSONResponse({"ok": True})
    resposta.delete_cookie(BISCOITO)
    return resposta


class TrocaDeSenha(BaseModel):
    atual: Senha
    nova: Senha


@rotas.post("/senha")
def trocar_senha(pedido: TrocaDeSenha, request: Request) -> Response:
    eu = _eu(request)
    quem = _de_onde(request, eu["login"])
    _contar_tentativa(quem)
    if not _senha_certa(pedido.atual, eu["senha"]):
        raise Recusa("A senha atual não confere.")
    with _trava:
        _falhas.pop(quem, None)
    with banco.abrir() as c:
        c.execute("update contas set senha = ? where id = ?", (_guardar_senha(pedido.nova), eu["id"]))
        c.execute("delete from sessoes where conta = ?", (eu["id"],))
        return _entrou(c, request, eu["id"])


# --- convites e contas --------------------------------------------------------


class Convite(BaseModel):
    papel: Papel = "colaborador"
    nome: Texto = ""
    equipe: Id | None = None
    pessoa: Id | None = None
    conta: Id | None = None  # para uma senha nova


@rotas.post("/convites")
def convidar(pedido: Convite, request: Request) -> dict:
    _eu(request)
    with banco.abrir() as c:
        c.execute("delete from convites where vence < ?", (time.time(),))
        papel, nome, equipe, pessoa = pedido.papel, pedido.nome, pedido.equipe, pedido.pessoa
        if pedido.conta:
            conta = c.execute("select * from contas where id = ?", (pedido.conta,)).fetchone()
            if not conta:
                raise Recusa("Esta conta não existe mais.", 404)
            papel, nome, equipe, pessoa = (conta[k] for k in ("papel", "nome", "equipe", "pessoa"))
            c.execute("delete from convites where conta = ?", (pedido.conta,))
        elif papel == "colaborador":
            if not equipe or not pessoa:
                raise Recusa("Diga de quem é a escala que o colaborador vai ver.")
            if c.execute("select 1 from contas where equipe = ? and pessoa = ?", (equipe, pessoa)).fetchone():
                raise Recusa("Esta pessoa já tem uma conta.", 409)
            c.execute("delete from convites where equipe = ? and pessoa = ?", (equipe, pessoa))
        chave = secrets.token_urlsafe(24)
        c.execute(
            "insert into convites values (?, ?, ?, ?, ?, ?, ?)",
            (_resumo(chave), papel, nome, equipe, pessoa, pedido.conta, time.time() + DURA_CONVITE),
        )
    return {"chave": chave, "dias": DURA_CONVITE // UM_DIA}


class Chave(BaseModel):
    chave: str = Field(max_length=100)


def _convite(c: sqlite3.Connection, chave: str) -> sqlite3.Row:
    achado = c.execute(
        "select convites.*, contas.login from convites left join contas on contas.id = conta where chave = ? and vence > ?",
        (_resumo(chave), time.time()),
    ).fetchone()
    if not achado:
        raise Recusa("Este convite já foi usado ou venceu. Peça outro ao gestor.", 404)
    return achado


@rotas.post("/convite")
def ver_convite(pedido: Chave) -> dict:
    if banco.caminho() is None:
        raise HTTPException(404)
    with banco.abrir() as c:
        achado = _convite(c, pedido.chave)
        return {k: achado[k] for k in ("nome", "papel", "login")}


class Aceite(Chave):
    login: Texto = ""
    senha: Senha


@rotas.post("/convite/aceitar")
def aceitar(pedido: Aceite, request: Request) -> Response:
    if banco.caminho() is None:
        raise HTTPException(404)
    with banco.abrir() as c:
        v = _convite(c, pedido.chave)
        if conta := v["conta"]:
            c.execute("update contas set senha = ? where id = ?", (_guardar_senha(pedido.senha), conta))
            c.execute("delete from sessoes where conta = ?", (conta,))
        else:
            conta = _nova_conta(c, pedido.login, v["nome"], pedido.senha, v["papel"], v["equipe"], v["pessoa"])
        c.execute("delete from convites where chave = ?", (v["chave"],))
        return _entrou(c, request, conta)


@rotas.get("/contas")
def listar(request: Request) -> dict:
    _eu(request)
    with banco.abrir() as c:
        contas = c.execute("select id, login, nome, papel, equipe, pessoa from contas order by papel desc, nome")
        contas = [dict(x) for x in contas]
        # O código do convite é o resumo da chave: serve para cancelar, e não para entrar.
        abertos = c.execute(
            "select chave as id, papel, nome, equipe, pessoa, conta from convites where vence > ? order by nome",
            (time.time(),),
        )
        return {"contas": contas, "convites": [dict(x) for x in abertos]}


@rotas.post("/convites/{convite}/apagar")
def cancelar_convite(convite: str, request: Request) -> dict:
    _eu(request)
    with banco.abrir() as c:
        c.execute("delete from convites where chave = ?", (convite,))
    return {"ok": True}


class DadosDaConta(BaseModel):
    nome: Texto
    login: Texto


@rotas.post("/contas/{conta}")
def mudar_conta(conta: str, pedido: DadosDaConta, request: Request) -> dict:
    _eu(request)
    login = _login(pedido.login)
    with banco.abrir() as c:
        try:
            mudou = c.execute(
                "update contas set nome = ?, login = ? where id = ?", (pedido.nome or login, login, conta)
            )
        except sqlite3.IntegrityError:
            raise Recusa("Já existe uma conta com este usuário. Escolha outro.") from None
        if not mudou.rowcount:
            raise Recusa("Esta conta não existe mais.", 404)
    return {"ok": True}


@rotas.post("/contas/{conta}/apagar")
def apagar(conta: str, request: Request) -> dict:
    _eu(request)
    with banco.abrir() as c:
        gestores = [x["id"] for x in c.execute("select id from contas where papel = 'gestor'")]
        if gestores == [conta]:
            raise Recusa("Esta é a única conta de gestor. Convide outro antes, ou apague tudo em Minha conta.", 409)
        c.execute("delete from contas where id = ?", (conta,))
    return {"ok": True}


class Confirmacao(BaseModel):
    senha: Senha


@rotas.post("/apagar-tudo")
def apagar_tudo(pedido: Confirmacao, request: Request) -> Response:
    """Volta ao começo: nenhuma conta, nenhuma equipe. Pede a senha porque não tem volta."""
    eu = _eu(request)
    quem = _de_onde(request, eu["login"])
    _contar_tentativa(quem)
    if not _senha_certa(pedido.senha, eu["senha"]):
        raise Recusa("A senha não confere.")
    with _trava:
        _falhas.pop(quem, None)
    with banco.abrir() as c:
        for tabela in ("periodos", "equipes", "convites", "sessoes", "contas"):
            c.execute(f"delete from {tabela}")
        c.execute("update geral set versao = versao + 1")
    resposta = JSONResponse({"ok": True})
    resposta.delete_cookie(BISCOITO)
    return resposta


@rotas.get("/copia-do-banco")
def baixar_copia(request: Request) -> Response:
    _eu(request)
    nome = f"escala-{time.strftime('%Y-%m-%d')}.db"
    return Response(
        banco.copia(),
        media_type="application/vnd.sqlite3",
        headers={"Content-Disposition": f'attachment; filename="{nome}"', "Cache-Control": "no-store"},
    )


# --- equipes e períodos -------------------------------------------------------


class Item(BaseModel):
    id: Id
    versao: int | None = None  # a que a tela conhece; None é novo
    dados: dict


class Periodo(Item):
    equipe: Id
    inicio: str = Field(pattern=r"^\d{4}-\d\d-\d\d$")
    publicado: bool = False


class Mudancas(BaseModel):
    equipes: list[Item] = []
    periodos: list[Periodo] = []
    apagar: list[Id] = []


@rotas.get("/versao")
def versao(request: Request) -> dict:
    _eu(request)
    with banco.abrir() as c:
        return {"versao": c.execute("select versao from geral").fetchone()[0]}


@rotas.get("/dados")
def dados(request: Request) -> Response:
    _eu(request)
    with banco.abrir() as c:
        equipes = c.execute("select * from equipes").fetchall()
        periodos = c.execute("select * from periodos order by inicio").fetchall()
        agora = c.execute("select versao from geral").fetchone()[0]
    # `dados` já é JSON: entra como está, sem ler e escrever de novo.
    lista_equipes = ",".join(
        f'{{"id":{json.dumps(e["id"])},"versao":{e["versao"]},"dados":{e["dados"]}}}' for e in equipes
    )
    lista_periodos = ",".join(
        f'{{"id":{json.dumps(p["id"])},"versao":{p["versao"]},"equipe":{json.dumps(p["equipe"])},'
        f'"publicado":{json.dumps(bool(p["publicado"]))},"dados":{p["dados"]}}}'
        for p in periodos
    )
    corpo = f'{{"versao":{agora},"equipes":[{lista_equipes}],"periodos":[{lista_periodos}]}}'.encode()
    cabecalhos = {"Cache-Control": "no-store"}
    if "gzip" in request.headers.get("accept-encoding", ""):
        corpo, cabecalhos["Content-Encoding"] = gzip.compress(corpo, 1), "gzip"
    return Response(corpo, media_type="application/json", headers=cabecalhos)


@rotas.post("/dados")
def gravar(pedido: Mudancas, request: Request) -> dict:
    """Tudo ou nada. Se outra pessoa mudou um destes itens antes, nada é gravado."""
    _eu(request)
    with banco.abrir() as c:
        nova = c.execute("select versao from geral").fetchone()[0] + 1
        for tabela, itens in (("equipes", pedido.equipes), ("periodos", pedido.periodos)):
            for item in itens:
                atual = c.execute(f"select versao from {tabela} where id = ?", (item.id,)).fetchone()
                if (atual["versao"] if atual else None) != item.versao:
                    raise Recusa("Outra pessoa mudou esta escala enquanto você editava.", 409)
        texto = {i.id: json.dumps(i.dados, ensure_ascii=False, separators=(",", ":")) for i in pedido.equipes}
        c.executemany(
            "insert into equipes values (:id, :versao, :dados)"
            " on conflict (id) do update set versao = :versao, dados = :dados",
            [{"id": i.id, "versao": nova, "dados": texto[i.id]} for i in pedido.equipes],
        )
        try:
            c.executemany(
                "insert into periodos values (:id, :equipe, :inicio, :publicado, :versao, :dados)"
                " on conflict (id) do update set equipe = :equipe, inicio = :inicio, publicado = :publicado,"
                " versao = :versao, dados = :dados",
                [
                    {
                        **p.model_dump(include={"id", "equipe", "inicio", "publicado"}),
                        "versao": nova,
                        "dados": json.dumps(p.dados, ensure_ascii=False, separators=(",", ":")),
                    }
                    for p in pedido.periodos
                ],
            )
        except sqlite3.IntegrityError:
            raise Recusa("A equipe desta escala não existe mais.", 409) from None
        c.executemany("delete from periodos where id = ?", [(i,) for i in pedido.apagar])
        c.execute("delete from equipes where id not in (select equipe from periodos)")
        c.execute("update geral set versao = ?", (nova,))
    return {"versao": nova}


@rotas.get("/minha-escala")
def minha_escala(request: Request) -> dict:
    """Só os períodos publicados, e deles só o que é da própria pessoa."""
    eu = _eu(request)
    with banco.abrir() as c:
        linhas = c.execute(
            "select equipes.dados as equipe, periodos.dados as periodo from periodos"
            " join equipes on equipes.id = periodos.equipe where equipe = ? and publicado order by inicio",
            (eu["equipe"],),
        ).fetchall()
    periodos, nome = [], ""
    for linha in linhas:
        periodo = json.loads(linha["periodo"])
        equipe = periodo.get("propria") or json.loads(linha["equipe"])
        eu_na_equipe = next((p for p in equipe.get("pessoas", []) if p["id"] == eu["pessoa"]), None)
        if not eu_na_equipe or not periodo.get("resultado"):
            continue
        meus = {eu["pessoa"]: periodo["resultado"]["atribuicoes"].get(eu["pessoa"], {})}
        usados = {x["turno"] for x in meus[eu["pessoa"]].values()}
        try:
            plano = Plano(
                **{k: periodo[k] for k in ("inicio", "semanas") if k in periodo},
                mensal=bool(periodo.get("mensal")),
                turnos=[t for t in equipe["turnos"] if t["id"] in usados],
                pessoas=[eu_na_equipe],
                regras=equipe.get("regras", {}),
                feriados=periodo.get("feriados", []),
            )
        except ValidationError:
            continue
        conta = conferir(plano, POSTOS.validate_python(meus))
        nome = equipe.get("nome", "")
        periodos.append(
            {
                "plano": plano.model_dump(mode="json", exclude={"anterior", "historico", "desde", "necessidade"}),
                "atribuicoes": meus,
                "numeros": conta["pessoas"][eu["pessoa"]],
            }
        )
    return {"equipe": nome, "pessoa": eu["pessoa"], "periodos": periodos}


# --- no terminal --------------------------------------------------------------


def senha_no_terminal() -> None:
    """`escala-senha`: para quando o único gestor esquece a senha. Pede acesso ao computador do servidor."""
    p = argparse.ArgumentParser(description="Troca a senha de uma conta da Escala 5x2.")
    p.add_argument("login")
    login = p.parse_args().login
    with banco.abrir() as c:
        conta = c.execute("select id from contas where login = ?", (login,)).fetchone()
        if not conta:
            raise SystemExit(f"Não há conta com o usuário {login}.")
    try:
        senha = _guardar_senha(getpass.getpass("Senha nova: "))
    except Recusa as erro:
        raise SystemExit(erro.texto) from None
    with banco.abrir() as c:
        c.execute("update contas set senha = ? where id = ?", (senha, conta["id"]))
        c.execute("delete from sessoes where conta = ?", (conta["id"],))
    print("Senha trocada.")
