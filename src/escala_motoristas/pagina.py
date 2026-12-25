"""Blocos HTML do relatório: um arquivo só, sem dependência externa e sem internet."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from html import escape

CSS = """
:root{color-scheme:light;--fundo:#f4f4f1;--folha:#fff;--tinta:#191919;--tinta2:#5f5f5f;--fio:#e2e2dd;
--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s1-claro:#cce3fd;--neutro:#c9c9c4;
--bom:#0aac23;--atencao:#fbb315;--critico:#dc3c3d;--asfalto:#22262a;--faixa:#f2c230}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--fundo:#111;--folha:#191919;--tinta:#efefef;
--tinta2:#9c9c9c;--fio:#303030;--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s1-claro:#0e3d7e;
--neutro:#4a4a4a;--asfalto:#1c1f22}}
*{box-sizing:border-box}
body{margin:0;background:var(--fundo);color:var(--tinta);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
header{background:var(--asfalto);color:#fff;padding:32px 0 28px;position:relative}
header::after{content:"";position:absolute;left:0;right:0;bottom:8px;height:3px;
background:repeating-linear-gradient(90deg,var(--faixa) 0 36px,transparent 36px 64px)}
header>div,main,footer{max-width:1240px;margin:0 auto}
header>div{padding:0 24px}
h1{font-size:28px;line-height:1.2;margin:0 0 6px;letter-spacing:-.02em}
header p{margin:0 0 8px;color:#c8ccd0;max-width:75ch}
main{padding:24px}
section{background:var(--folha);border-radius:10px;padding:20px 24px;margin:0 0 16px}
h2{font-size:18px;margin:0 0 4px;letter-spacing:-.01em}
section>p{margin:0 0 16px;color:var(--tinta2);max-width:80ch}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:0 0 16px}
.kpi{background:var(--folha);border-radius:10px;padding:16px 18px}
.kpi b{display:block;font-size:28px;line-height:1.15;font-weight:650;letter-spacing:-.02em}
.kpi span{color:var(--tinta2);font-size:13px;display:block}
.kpi b .selo{color:var(--tinta);font-size:19px;line-height:1.7;white-space:normal}
.rolagem{overflow-x:auto}
.rolagem+.rolagem{margin-top:24px}
.rolagem+p{margin:10px 0 24px;color:var(--tinta2)}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:14px}
th{text-align:left;font-weight:600;color:var(--tinta2);font-size:13px}
th,td{padding:8px 12px 8px 0;border-bottom:1px solid var(--fio);vertical-align:top}
tr:last-child td{border-bottom:0}
.num{text-align:right}
.selo{white-space:nowrap;font-size:13px}
.selo i{font-style:normal;font-weight:700;margin-right:5px}
.bom i{color:var(--bom)}.atencao i{color:var(--atencao)}.critico i{color:var(--critico)}
.barra{display:grid;grid-template-columns:minmax(110px,200px) 1fr minmax(80px,auto);gap:12px;align-items:center;padding:4px 0;font-size:14px}
.barra .trilho{height:14px;position:relative}
.barra .trilho i{position:absolute;top:0;bottom:0;background:var(--s1);border-radius:0 4px 4px 0;min-width:2px}
.barra .trilho i.neg{background:var(--s2);border-radius:4px 0 0 4px}
.barra .valor{text-align:right;font-variant-numeric:tabular-nums}
svg text{fill:var(--tinta2);font:12px system-ui,-apple-system,"Segoe UI",sans-serif}
.legenda{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0 0 12px;font-size:13px;color:var(--tinta2)}
.legenda i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
#dica{position:fixed;z-index:9;pointer-events:none;background:var(--asfalto);color:#fff;padding:7px 10px;border-radius:6px;
font-size:13px;max-width:320px;white-space:pre-line;visibility:hidden}
footer{padding:0 24px 32px;color:var(--tinta2);font-size:13px}
@media (max-width:600px){main{padding:12px}section{padding:16px}header{padding:24px 0 26px}header>div{padding:0 16px}h1{font-size:23px}
.kpis{grid-template-columns:1fr 1fr}.barra{grid-template-columns:96px 1fr auto}}
"""

JS = """
const d=document.getElementById('dica');
addEventListener('pointermove',e=>{const a=e.target.closest&&e.target.closest('[data-dica]');
if(!a){d.style.visibility='hidden';return}d.textContent=a.dataset.dica;d.style.visibility='visible';
const x=Math.min(e.clientX+14,innerWidth-d.offsetWidth-8),y=e.clientY+18+d.offsetHeight>innerHeight?e.clientY-d.offsetHeight-10:e.clientY+18;
d.style.left=x+'px';d.style.top=y+'px'});
"""


class Html(str):
    """Texto que já é HTML e não deve ser escapado de novo."""


def texto(valor: object) -> str:
    return valor if isinstance(valor, Html) else escape(str(valor))


def selo(estado: str, rotulo: str) -> Html:
    """Estado nunca vai só pela cor: sempre ícone e palavra."""
    icone = {"bom": "✓", "atencao": "!", "critico": "✕"}[estado]
    return Html(f'<span class="selo {estado}"><i>{icone}</i>{escape(rotulo)}</span>')


def kpis(itens: Iterable[tuple[str, object, object]]) -> Html:
    blocos = (
        f'<div class="kpi"><span>{texto(r)}</span><b>{texto(v)}</b><span>{texto(d)}</span></div>' for r, v, d in itens
    )
    return Html(f'<div class="kpis">{"".join(blocos)}</div>')


def tabela(cabecalho: Sequence[str], linhas: Iterable[Sequence[object]], numericas: Sequence[int] = ()) -> Html:
    def classe(i: int) -> str:
        return ' class="num"' if i in numericas else ""

    topo = "".join(f"<th{classe(i)}>{texto(c)}</th>" for i, c in enumerate(cabecalho))
    corpo = "".join(
        "<tr>" + "".join(f"<td{classe(i)}>{texto(c)}</td>" for i, c in enumerate(linha)) + "</tr>" for linha in linhas
    )
    return Html(f'<div class="rolagem"><table><thead><tr>{topo}</tr></thead><tbody>{corpo}</tbody></table></div>')


def barras(itens: Sequence[tuple[str, float, str, str]]) -> Html:
    """Barras horizontais: (rótulo, valor, valor escrito, dica). Negativo cresce para a esquerda do zero."""
    maior = max([v for _, v, _, _ in itens] + [0.0])
    menor = min([v for _, v, _, _ in itens] + [0.0])
    faixa = (maior - menor) or 1
    zero = -menor / faixa * 100
    saida = []
    for rotulo, valor, escrito, dica in itens:
        largura = abs(valor) / faixa * 100
        inicio = zero - largura if valor < 0 else zero
        classe = ' class="neg"' if valor < 0 else ""
        saida.append(
            f'<div class="barra" data-dica="{escape(dica)}"><span>{escape(rotulo)}</span>'
            f'<span class="trilho"><i{classe} style="left:{inicio:.2f}%;width:{largura:.2f}%"></i></span>'
            f'<span class="valor">{escape(escrito)}</span></div>'
        )
    return Html("".join(saida))


def legenda(itens: Iterable[tuple[str, str]]) -> Html:
    return Html(
        '<div class="legenda">'
        + "".join(f'<span><i style="background:{cor}"></i>{escape(nome)}</span>' for nome, cor in itens)
        + "</div>"
    )


def secao(titulo: str, conteudo: str, explicacao: str = "") -> Html:
    p = f"<p>{texto(explicacao)}</p>" if explicacao else ""
    return Html(f"<section><h2>{escape(titulo)}</h2>{p}{conteudo}</section>")


def pagina(titulo: str, subtitulo: str, corpo: str, rodape: str = "Dados fictícios, gerados para demonstração.") -> str:
    return (
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>{escape(titulo)}</title><style>{CSS}</style></head><body>"
        f"<header><div><h1>{escape(titulo)}</h1><p>{escape(subtitulo)}</p></div></header>"
        f'<main>{corpo}</main><footer>{escape(rodape)}</footer><div id="dica"></div><script>{JS}</script></body></html>'
    )


def numero(valor: float, casas: int = 0) -> str:
    """1234.5 -> 1.234,5"""
    return f"{valor:,.{casas}f}".replace(",", "_").replace(".", ",").replace("_", ".")


def reais(valor: float, casas: int = 0) -> str:
    sinal = "-" if valor < 0 else ""
    return f"{sinal}R$ {numero(abs(valor), casas)}"
