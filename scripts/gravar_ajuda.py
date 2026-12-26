"""Grava no programa de verdade os GIFs da tela "Como usar" e, em docs/, o GIF e as telas do repositório.

Com a página montada (`npm run montar`) e o Chrome instalado:

    uv run --no-project --with playwright --with pillow python scripts/gravar_ajuda.py [passo ...]

Cada gravação abre um servidor só dela, com um banco temporário: não toca nas suas contas nem nas suas escalas.

Sem nome de passo, grava tudo. Além dos passos, há `tour` (docs/tour.gif) e `telas` (docs/*.png).
"""

import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections import Counter
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from contextlib import contextmanager
from datetime import date, timedelta
from itertools import product
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import Locator, Page, sync_playwright

RAIZ = Path(__file__).parents[1]
SAIDA = RAIZ / "web" / "public" / "ajuda"
DOCS = RAIZ / "docs"
TELAS = {"pc": (960, 600, 1.5), "cel": (390, 700, 1.75), "tour": (1280, 890, 1.25)}
AZUL = (27, 100, 190)

MES = (date.today().replace(day=1) + timedelta(days=32)).replace(day=1)
CSV = "nome;funcao;carga_horaria_semanal;turnos;dias_indisponiveis;ausencias;validade_documento\n" + "\n".join(
    f"{nome};{funcao};42;;;;"
    for nome, funcao in [
        ("Bruno Lima", "Atendimento"),
        ("Carla Dias", "Atendimento"),
        ("Diego Reis", "Atendimento"),
        ("Elaine Costa", "Atendimento"),
        ("Fabiana Melo", "Atendimento"),
        ("Gustavo Pires", "Cozinha"),
        ("Helena Prado", "Cozinha"),
        ("Igor Nunes", "Cozinha"),
    ]
)


@contextmanager
def servidor(segundos: int = 60) -> Iterator[str]:
    """O programa numa porta livre, com banco vazio. `segundos` é o tempo máximo de cada cálculo."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        porta = s.getsockname()[1]
    endereco = f"http://localhost:{porta}/"
    with tempfile.TemporaryDirectory() as pasta:
        ambiente = {**os.environ, "ESCALA_BANCO": f"{pasta}/escala.db", "ESCALA_SEGUNDOS_MAX": str(segundos)}
        ambiente.pop("ESCALA_DEMONSTRACAO", None)
        programa = subprocess.Popen(
            [RAIZ / ".venv" / "bin" / "escala", "--porta", str(porta)],
            env=ambiente,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            for _ in range(100):
                try:
                    urllib.request.urlopen(f"{endereco}api/saude").close()
                    break
                except OSError:
                    time.sleep(0.1)
            yield endereco
        finally:
            programa.terminate()
            programa.wait()


def pessoa(nome: str, funcao: str) -> dict:
    return {
        "id": nome.split()[0].lower(),
        "nome": nome,
        "funcoes": [funcao],
        "carga_semanal": 42,
        "turnos": None,
        "dias_indisponiveis": [],
        "ausencias": [],
        "validade_documento": None,
    }


def cafe(gente: int = 0, vagas: bool = False) -> dict:
    equipe = [pessoa("Ana Souza", "Atendimento")] + [pessoa(*x.split(";")[:2]) for x in CSV.splitlines()[1:]]
    funcoes = list(dict.fromkeys(p["funcoes"][0] for p in equipe[:gente]))
    pedido = {"Atendimento": {"manha": [2] * 7, "tarde": [2] * 7}, "Cozinha": {"manha": [1] * 7, "tarde": [1] * 7}}
    return {
        "id": "cafe",
        "nome": "Café da Praça",
        "inicio": MES.isoformat(),
        "semanas": 1,
        "mensal": True,
        "funcoes": funcoes,
        "turnos": [
            {"id": "manha", "nome": "Manhã", "inicio": "06:00", "fim": "15:24", "intervalo": 60},
            {"id": "tarde", "nome": "Tarde", "inicio": "12:36", "fim": "22:00", "intervalo": 60},
        ],
        "pessoas": equipe[:gente],
        "necessidade": pedido if vagas else {},
        "dias_fechados": [],
        "regras": {},
        "regras_da_equipe": [],
        "anterior": {},
        "resultado": None,
    }


def escolher_cores(quadros: list[Image.Image]) -> list[tuple]:
    """Até 256 cores, das mais usadas para as menos, sem nenhuma cor usada ficar longe de uma escolhida.

    A paleta do Pillow divide pelo volume, e o fundo tomava o lugar das cores pequenas, como a de um turno.
    """
    contagem: Counter = Counter()
    for q in quadros:
        for n, cor in q.getcolors(1 << 24):
            contagem[cor] += n
    usadas = [cor for cor, n in contagem.most_common() if n >= 30]
    distancia = 6
    while True:
        cores: list[tuple] = []
        for r, g, b in usadas:
            if all((r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2 > distancia**2 for x, y, z in cores):
                cores.append((r, g, b))
                if len(cores) > 256:
                    break
        if len(cores) <= 256:
            return cores
        distancia += 2


class Gravacao:
    """Junta quadros e desenha neles o cursor, que o navegador não mostra na captura."""

    passos = 9  # quadros de cada caminho do cursor

    def __init__(self, pagina: Page, tela: str, endereco: str):
        self.g, self.tela, self.endereco = pagina, tela, endereco
        self.largura, self.altura, self.escala = TELAS[tela]
        self.x, self.y = self.largura * 0.6, self.altura * 0.75
        self.quadros: list[Image.Image] = []
        self.tempos: list[int] = []
        self.fundo: Image.Image | None = None

    def _quadro(self, ms: int, apertando: bool = False) -> None:
        im = self.fundo.copy()
        d = ImageDraw.Draw(im, "RGBA")
        e, x, y = self.escala, self.x * self.escala, self.y * self.escala
        if self.tela == "cel" or apertando:
            r = (20 if apertando else 14) * e
            d.ellipse((x - r, y - r, x + r, y + r), fill=(*AZUL, 90), outline=(*AZUL, 255), width=round(2 * e))
        if self.tela == "pc":
            seta = [(0, 0), (0, 17), (4, 13.2), (6.8, 19.5), (9.6, 18.3), (6.9, 12.2), (12.2, 12.2)]
            pontos = [(x + a * e * 1.25, y + b * e * 1.25) for a, b in seta]
            d.polygon(pontos, fill=(20, 20, 20))
            d.line([*pontos, pontos[0]], fill="white", width=round(1.6 * e), joint="curve")
        self.quadros.append(im)
        self.tempos.append(ms)

    def ver(self, ms: int = 700, espera: int = 250) -> None:
        self.g.wait_for_timeout(espera)
        self.fundo = Image.open(io.BytesIO(self.g.screenshot())).convert("RGB")
        self._quadro(ms)

    def ir(self, alvo: Locator) -> None:
        alvo.wait_for()
        caixa = alvo.bounding_box()
        topo, base = 8, self.altura - 8
        if caixa["y"] < topo or caixa["y"] + caixa["height"] > base:
            alvo.evaluate("e => e.scrollIntoView({block: 'center'})")
            self.ver(350, 120)
            caixa = alvo.bounding_box()
        fim_x = caixa["x"] + min(caixa["width"] / 2, 90)
        fim_y = caixa["y"] + caixa["height"] / 2
        x, y, n = self.x, self.y, self.passos
        for i in range(1, n + 1):
            t = i / n
            t = t * t * (3 - 2 * t)
            self.x, self.y = x + (fim_x - x) * t, y + (fim_y - y) * t
            self._quadro(45)
        self.g.mouse.move(fim_x, fim_y)

    def clicar(self, alvo: Locator, ms: int = 700, espera: int = 250) -> None:
        self.ir(alvo)
        self._quadro(180)
        self._quadro(200, apertando=True)
        self.g.mouse.click(self.x, self.y)
        self.ver(ms, espera)

    def digitar(self, alvo: Locator, texto: str, ms: int = 500) -> None:
        self.clicar(alvo, 200, 60)
        for i in range(0, len(texto), 2):
            self.g.keyboard.type(texto[i : i + 2])
            self.ver(80, 15)
        self.tempos[-1] = ms

    def arquivo(self, passo: str) -> Path:
        return SAIDA / f"{passo}-{self.tela}.gif"

    def salvar(self, passo: str) -> str:
        self.tempos[-1] = 2400
        # Uma paleta só para todos os quadros: sem cintilar, e só o que muda ocupa espaço.
        paleta = Image.new("P", (1, 1))
        cores = escolher_cores(self.quadros)
        paleta.putpalette([canal for cor in cores + cores[:1] * (256 - len(cores)) for canal in cor])
        prontos = [q.quantize(palette=paleta, dither=Image.Dither.NONE) for q in self.quadros]
        gif = self.arquivo(passo)
        prontos[0].save(gif, save_all=True, append_images=prontos[1:], duration=self.tempos, loop=0, optimize=False)
        if gif.parent == SAIDA:
            self.fundo.save(gif.with_suffix(".webp"), quality=82)
        return f"{gif.name}: {gif.stat().st_size // 1024} KB, {sum(self.tempos) / 1000:.0f} s, {len(prontos)} quadros"


def botao(g: Page, nome: str) -> Locator:
    return g.get_by_role("button", name=nome).first


def plano(v: Gravacao) -> None:
    g = v.g
    v.ver(900)
    v.clicar(g.locator(".seletor"))
    v.clicar(botao(g, "Criar plano"), 900)
    v.digitar(g.get_by_label("Nome do plano"), "Café da Praça")
    v.clicar(g.locator("dialog footer .principal"), 1200)


def pessoas(v: Gravacao) -> None:
    g = v.g
    v.ver(900)
    v.clicar(botao(g, "Adicionar pessoa"))
    v.digitar(g.locator("dialog .campo input").first, "Ana Souza")
    v.digitar(g.get_by_label("Outra função"), "Atendimento")
    v.clicar(g.locator("dialog footer .principal"), 1200)


def csv(v: Gravacao) -> None:
    g = v.g
    v.ver(900)
    v.clicar(botao(g, "Importar CSV"), 1500)
    with g.expect_file_chooser() as escolha:
        v.clicar(g.locator(".soltar"), 100)
    escolha.value.set_files({"name": "equipe.csv", "mimeType": "text/csv", "buffer": CSV.encode()})
    g.wait_for_selector("dialog [role=status]")
    v.ver(1900)
    v.clicar(g.locator("dialog footer .principal"), 1200)


def turnos(v: Gravacao) -> None:
    g = v.g
    v.ver(900)
    v.clicar(g.get_by_role("link", name="Turnos e regras"), 1100)
    v.clicar(botao(g, "Vagas por semana"), 1100)
    for turno in ("Manhã", "Tarde"):
        campo = g.get_by_label(f"Atendimento, {turno}, seg")
        v.digitar(campo, "2")
        v.clicar(g.locator("tr", has=campo).get_by_role("button", name="Repetir a segunda"), 900)


def regras(v: Gravacao) -> None:
    g = v.g
    v.ver(900)
    v.clicar(g.get_by_role("link", name="Turnos e regras"), 1300)
    v.clicar(botao(g, "Descanso"), 900)
    campo = g.locator(".regra", has_text="Folgas por semana").locator("input")
    v.digitar(campo, "1", 1900)
    g.keyboard.press("Backspace")
    g.keyboard.type("2")
    v.ver(900)
    v.clicar(botao(g, "Só da sua equipe"), 900)
    v.clicar(botao(g, "Duas pessoas em turnos separados"), 1400)


def esperar_calculo(v: Gravacao, ate_o_fim: bool = False) -> None:
    g = v.g
    for _ in range(6):
        v.ver(300, 300)
    parar = botao(g, "Parar e usar esta")
    if not ate_o_fim and parar.is_visible():
        g.get_by_text("Todas as vagas cobertas").first.wait_for(timeout=60000)
        parar.click()
    g.wait_for_selector(".calculando", state="detached", timeout=60000)
    g.wait_for_selector(".situacao .boa")
    v.ver(1600, 400)


def gerar(v: Gravacao) -> None:
    v.ver(1000)
    v.clicar(v.g.locator(".topo > .gerar"), 300, 200)
    esperar_calculo(v)


def periodo(v: Gravacao) -> None:
    g = v.g
    v.ver(1100)
    v.clicar(g.locator(".do-periodo"), 1300)
    v.clicar(g.get_by_role("radio", name="Quinzenal"), 1300)
    v.clicar(g.get_by_role("radio", name="Mensal"), 900)
    v.clicar(g.locator(".meses [aria-pressed=true] + button"), 1200)
    v.clicar(g.locator("dialog footer .principal"), 300, 200)
    esperar_calculo(v)


def gerar_o_ano(v: Gravacao) -> None:
    g = v.g
    v.clicar(g.locator(".filtros .principal"), 300, 200)
    # Um quadro por mês que fica pronto.
    for prontos in range(12):
        v.ver(330, 0)
        g.wait_for_function(
            "n => document.querySelectorAll('.tabela-do-ano thead .boa').length > n || !document.querySelector('.calculando')",
            arg=prontos,
            timeout=60000,
        )
    g.wait_for_selector(".calculando", state="detached", timeout=60000)
    g.locator(".filtros").get_by_role("button", name="Tudo em dia").wait_for()


def ano(v: Gravacao) -> None:
    g = v.g
    v.ver(900)
    v.clicar(g.get_by_role("link", name="Ano", exact=True), 1500)
    gerar_o_ano(v)
    v.ver(2600, 400)
    v.clicar(g.locator(".filtros .visoes").get_by_role("button", name="Feriados"), 2000)
    v.clicar(g.locator(".tabela-do-ano thead button").nth(MES.month), 2000)


def contas(v: Gravacao) -> None:
    g = v.g
    # A escala fica pronta antes de gravar: aqui o assunto é a conta.
    g.locator(".topo > .gerar").click()
    g.wait_for_selector(".situacao .boa", timeout=60000)
    g.wait_for_selector(".calculando", state="detached", timeout=60000)
    g.wait_for_selector(".recado p", state="detached", timeout=20000)
    v.ver(900)
    v.clicar(g.get_by_role("link", name="Criar conta"), 900)
    v.digitar(g.get_by_label("Seu nome"), "Carla Dias")
    v.digitar(g.get_by_label("Usuário"), "carla")
    v.digitar(g.get_by_label("Senha"), "segredo123")
    v.clicar(g.locator("dialog footer .principal"), 100, 0)
    g.get_by_role("link", name="Carla", exact=True).wait_for()
    g.wait_for_selector(".situacao .boa")
    v.ver(1000)
    v.clicar(botao(g, "Publicar"), 1500, 500)
    v.clicar(g.get_by_role("link", name="Carla", exact=True), 1300, 500)
    # O aviso de que o endereço só abre neste computador não vale para quem hospeda.
    g.add_style_tag(content=".link-criado .critica { display: none }")
    v.clicar(botao(g, "Criar link"), 2200, 500)
    link = g.locator(".link-criado input").input_value()
    # Daqui em diante, o aparelho de quem recebeu o link.
    outra = g.context.browser.new_context(
        viewport={"width": v.largura, "height": v.altura},
        device_scale_factor=v.escala,
        locale="pt-BR",
        timezone_id="America/Sao_Paulo",
        reduced_motion="reduce",
    ).new_page()
    outra.goto(link)
    outra.get_by_label("Usuário").fill("alice")
    outra.get_by_label("Senha").fill("segredo456")
    v.g = outra
    v.ver(1300)
    v.clicar(outra.locator("form .principal"), 100, 0)
    outra.wait_for_selector(".minha")
    v.ver(3000, 600)


def trocar(v: Gravacao) -> None:
    g = v.g
    v.ver(900)
    celula = g.locator(".celula.cheia").first
    v.clicar(celula, 1900, 700)
    v.clicar(g.locator(".balao button").filter(has_text="Intermediário"), 1500, 700)


def filtrar(v: Gravacao) -> None:
    g = v.g
    v.ver(1100)
    terceira = g.locator(".faixa-de-semanas button").filter(has_text="3ª semana")
    terceira.evaluate("e => e.scrollIntoView({inline: 'center', block: 'nearest'})")
    v.ver(500)
    v.clicar(terceira, 1500)
    v.clicar(g.locator(".por-semana > button").last, 1300)
    v.clicar(g.get_by_role("button", name="Pessoas", exact=True), 900)
    for nome in ("Bento Torres", "Davi Nunes"):
        v.clicar(g.get_by_role("checkbox", name=nome), 700)
    g.keyboard.press("Escape")
    v.ver(1500)
    v.clicar(g.get_by_role("link", name="Por pessoa"), 1600)
    v.clicar(g.locator(".por-semana > button").first, 1900)


def visoes(v: Gravacao) -> None:
    g = v.g
    v.ver(1500)
    for nome in ("Por turno", "Linha do dia", "Por pessoa"):
        v.clicar(g.get_by_role("link", name=nome), 1900, 300)


#         roteiro, endereço, plano de partida (None: o exemplo que já vem no programa)
PASSOS = {
    "plano": (plano, "#/escala", None),
    "pessoas": (pessoas, "#/pessoas", cafe()),
    "csv": (csv, "#/pessoas", cafe(1)),
    "turnos": (turnos, "#/escala", cafe(6)),
    "regras": (regras, "#/escala", cafe(9, True)),
    "gerar": (gerar, "#/escala", cafe(9, True)),
    "periodo": (periodo, "#/escala", None),
    "ano": (ano, "#/escala", None),
    "trocar": (trocar, "#/escala", None),
    "filtrar": (filtrar, "#/escala", None),
    "visoes": (visoes, "#/escala", None),
    "contas": (contas, "#/escala", lambda endereco: loja_pronta(endereco)),
    "tour": (lambda v: tour(v), "#/pessoas", lambda endereco: loja(endereco)[0]),
}
# Doze meses de verdade levariam minutos; com menos tempo por mês, as vagas saem cobertas do mesmo jeito.
SEGUNDOS = {"ano": 6, "contas": 6, "tour": 6, "telas": 6}


def gravar(passo: str, tela: str) -> str:
    with servidor(SEGUNDOS.get(passo, 60)) as endereco:
        return telas(endereco) if passo == "telas" else gravar_passo(passo, tela, endereco)


def gravar_passo(passo: str, tela: str, endereco: str) -> str:
    roteiro, onde, partida = PASSOS[passo]
    if callable(partida):
        partida = partida(endereco)
    largura, altura, escala = TELAS[tela]
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        c = b.new_context(
            viewport={"width": largura, "height": altura},
            device_scale_factor=escala,
            locale="pt-BR",
            timezone_id="America/Sao_Paulo",
            reduced_motion="reduce",
        )
        if partida:
            guardado = json.dumps({"planos": [partida], "atual": partida["id"]})
            c.add_init_script(f"localStorage.getItem('escala-5x2') || localStorage.setItem('escala-5x2', {guardado!r})")
        g = c.new_page()
        g.set_default_timeout(10000)
        g.goto(endereco + onde)
        g.wait_for_selector("main > *")
        if not partida:
            g.wait_for_selector(".boa")
        g.add_style_tag(content="::-webkit-scrollbar { display: none } html { scrollbar-gutter: auto }")
        v = (Tour if passo == "tour" else Gravacao)(g, tela, endereco)
        roteiro(v)
        b.close()
    return v.salvar(passo)


LEGENDAS = [
    "Importe a equipe de uma planilha",
    "Diga os turnos e quantas pessoas cada um pede",
    "Confira as regras: elas já vêm com o padrão da lei",
    "Gere a escala do mês inteiro",
    "Troque à mão, veja o que muda e desfaça se quiser",
    "Por turno: quem está em cada um",
    "Linha do dia: quantas pessoas há a cada hora",
    "Por pessoa: horas, folgas e domingos de cada um",
    "O ano inteiro, com domingos e feriados divididos por igual",
    "Filtre por semana, por pessoa ou por dia",
    "Escolha mês, quinzena ou semana",
    "Baixe em CSV ou imprima",
]
FAIXA = 60


class Tour(Gravacao):
    """O programa todo num GIF só, com uma faixa embaixo que diz o que está acontecendo."""

    passos = 6
    ritmo = 0.72

    def __init__(self, pagina: Page, tela: str, endereco: str):
        super().__init__(pagina, tela, endereco)
        faixas = pagina.context.new_page()
        faixas.goto(endereco)
        faixas.set_viewport_size({"width": self.largura, "height": FAIXA})
        self.faixas = []
        for i, texto in enumerate(LEGENDAS):
            barras = "".join(
                f'<i style="width:22px;height:5px;border-radius:2px;background:{"#5aa5ff" if k <= i else "#46536a"}"></i>'
                for k in range(len(LEGENDAS))
            )
            faixas.evaluate(
                "html => { document.body.innerHTML = html }",
                f'<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:space-between;padding:0 24px;background:#0f1620;color:#fff;font-size:25px;font-weight:650">'
                f'<span>{texto}</span><span style="display:flex;gap:4px">{barras}</span></div>',
            )
            faixas.wait_for_timeout(60)
            self.faixas.append(Image.open(io.BytesIO(faixas.screenshot())).convert("RGB"))
        faixas.close()
        self.etapa = 0

    def _quadro(self, ms: int, apertando: bool = False) -> None:
        super()._quadro(round(ms * self.ritmo), apertando)
        tela, faixa = self.quadros[-1], self.faixas[self.etapa]
        inteiro = Image.new("RGB", (tela.width, tela.height + faixa.height))
        inteiro.paste(tela, (0, 0))
        inteiro.paste(faixa, (0, tela.height))
        self.quadros[-1] = inteiro

    def passar(self, ms: int = 500) -> None:
        self.etapa += 1
        self.ver(ms, 0)

    def arquivo(self, passo: str) -> Path:
        return DOCS / f"{passo}.gif"


def loja(endereco: str) -> tuple[dict, str, list[dict]]:
    """O exemplo da loja sem ninguém, a equipe dele num CSV e em dados."""
    with urllib.request.urlopen(f"{endereco}api/exemplos/loja") as resposta:
        plano = json.load(resposta)["plano"]
    turnos = {t["id"]: t["nome"] for t in plano["turnos"]}
    linhas = [CSV.splitlines()[0]]
    for p in plano["pessoas"]:
        ausencias = " | ".join(
            " a ".join(date.fromisoformat(a[k]).strftime("%d/%m/%Y") for k in ("de", "ate")) for a in p["ausencias"]
        )
        campos = [
            p["nome"],
            " | ".join(p["funcoes"]),
            f"{p['carga_semanal']:g}".replace(".", ","),
            " | ".join(turnos[t] for t in p["turnos"] or []),
            " | ".join(p["dias_indisponiveis"]),
            ausencias,
            "",
        ]
        linhas.append(";".join(campos))
    return (
        {
            **plano,
            "id": "loja",
            "nome": "Loja do Centro",
            "pessoas": [],
            "anterior": {},
            "regras_da_equipe": [],
            "resultado": None,
        },
        "\n".join(linhas),
        plano["pessoas"],
    )


def loja_pronta(endereco: str) -> dict:
    """A loja com a equipe, como se alguém a tivesse feito: só falta gerar."""
    plano, _, pessoas = loja(endereco)
    return {**plano, "pessoas": [{**p, "id": f"loja-{p['id']}"} for p in pessoas]}


def tour(v: Tour) -> None:
    g = v.g
    v.ver(700)
    v.clicar(botao(g, "Importar CSV"), 700)
    with g.expect_file_chooser() as escolha:
        v.clicar(g.locator(".soltar"), 100)
    escolha.value.set_files({"name": "equipe.csv", "mimeType": "text/csv", "buffer": loja(v.endereco)[1].encode()})
    g.wait_for_selector("dialog [role=status]")
    v.ver(1100)
    v.clicar(g.locator("dialog footer .principal"), 1300)

    aviso = g.add_style_tag(content=".recado { display: none }")
    v.passar()
    v.clicar(g.get_by_role("link", name="Turnos e regras"), 1200)
    v.clicar(botao(g, "Vagas por semana"), 1500)
    v.passar()
    v.clicar(botao(g, "Jornada"), 1000)
    v.clicar(botao(g, "Descanso"), 1300)

    v.passar()
    v.clicar(g.locator("dialog footer .gerar"), 300, 200)
    aviso.evaluate("e => { e.disabled = true; e.textContent = '' }")
    esperar_calculo(v, ate_o_fim=True)
    v.tempos[-1] = 2600

    aviso.evaluate("e => { e.textContent = '.recado { display: none }'; e.disabled = false }")
    v.passar()
    v.clicar(g.locator(".calendario tbody tr:not(.grupo)").nth(3).locator(".celula.cheia").nth(2), 1700, 700)
    v.clicar(g.locator(".balao button:not([aria-current=true]):not(:has(.critica))").first, 1300, 700)
    v.clicar(g.locator(".ferramentas").get_by_role("button", name="Desfazer"), 700, 500)

    for visao, ms in (("Por turno", 2000), ("Linha do dia", 2000), ("Por pessoa", 2000)):
        v.passar(250)
        v.clicar(g.get_by_role("link", name=visao), ms, 300)

    v.passar(250)
    v.clicar(g.get_by_role("link", name="Ano", exact=True), 1200, 300)
    gerar_o_ano(v)
    v.ver(2600, 400)
    v.clicar(g.locator(".filtros .visoes").get_by_role("button", name="Feriados"), 1500)

    v.passar(250)
    v.clicar(g.get_by_role("link", name="Calendário"), 500, 300)
    v.clicar(g.locator(".faixa-de-semanas button").filter(has_text="3ª semana"), 1400)
    v.clicar(g.get_by_role("button", name="Pessoas", exact=True), 400)
    for nome in ("Bento Torres", "Davi Nunes", "Elisa Rocha"):
        v.clicar(g.get_by_role("checkbox", name=nome), 200, 120)
    g.keyboard.press("Escape")
    v.ver(1500)
    v.clicar(botao(g, "Limpar"), 500)

    v.passar(250)
    v.clicar(g.locator(".do-periodo"), 1000)
    v.clicar(g.get_by_role("radio", name="Quinzenal"), 900)
    v.clicar(g.get_by_role("radio", name="Semanal"), 900)
    g.keyboard.press("Escape")
    v.ver(400)

    v.passar(250)
    v.ir(botao(g, "Baixar CSV"))
    v.ver(700, 100)
    v.ir(botao(g, "Imprimir"))
    v.ver(2000, 100)


def telas(endereco: str) -> str:
    """As imagens do LEIA-ME, com o exemplo da loja."""
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        g = b.new_page(
            viewport={"width": 1440, "height": 900}, device_scale_factor=1.5, locale="pt-BR", reduced_motion="reduce"
        )
        g.goto(endereco)
        g.wait_for_selector(".boa")
        for nome, onde in {
            "calendario": "escala/calendario",
            "turnos": "escala/turnos",
            "dia": "escala/dia",
            "pessoa": "escala/pessoa",
            "regras": "vagas",
        }.items():
            if nome == "regras":
                g.goto(endereco + "#/escala/calendario")
            g.goto(f"{endereco}#/{onde}")
            g.wait_for_timeout(600)
            g.evaluate("document.activeElement?.blur()")
            g.screenshot(path=DOCS / f"{nome}.png")
        g.goto(endereco + "#/escala/ano")
        if g.locator(".filtros .passador b").inner_text() != str(MES.year):
            botao(g, "Próximo ano").click()
        g.locator(".filtros .principal").click()
        g.locator(".filtros").get_by_role("button", name="Tudo em dia").wait_for(timeout=400000)
        g.reload()
        g.wait_for_selector(".tabela-do-ano")
        g.wait_for_timeout(600)
        g.screenshot(path=DOCS / "ano.png")
        b.close()
    return "telas em docs/"


if __name__ == "__main__":
    SAIDA.mkdir(parents=True, exist_ok=True)
    pedidos = sys.argv[1:] or [*PASSOS, "telas"]
    do_repositorio = {"tour", "telas"}
    tarefas = [(passo, "tour") for passo in pedidos if passo in do_repositorio]
    tarefas += product([passo for passo in pedidos if passo not in do_repositorio], ("pc", "cel"))
    with ProcessPoolExecutor(4) as grupo:
        for linha in grupo.map(gravar, *zip(*tarefas, strict=True)):
            print(linha)
