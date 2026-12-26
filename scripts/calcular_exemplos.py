"""Recalcula as escalas prontas dos exemplos. Rode depois de mudar src/escala/exemplos.py."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from escala.auditoria import conferir
from escala.em_ordem import escalar_em_ordem
from escala.exemplos import FABRICAS, PRONTOS, inteiro, proxima_segunda
from escala.modelos import Plano
from escala.solver import resolver


def calcular(chave: str):
    plano = Plano(**inteiro(chave, proxima_segunda(date.today())))
    em_ordem = escalar_em_ordem(plano)
    r = resolver(plano, segundos=40, paciencia=15, trabalhadores=3, partida=em_ordem)
    c = conferir(plano, r.atribuicoes)
    print(
        chave, f"{r.segundos:.0f}s", c["resumo"], f"em ordem: {conferir(plano, em_ordem)['resumo']}", c["violacoes"][:3]
    )
    dias = {
        p: {str((d - plano.inicio).days): [x.turno, x.funcao] for d, x in sorted(postos.items())}
        for p, postos in r.atribuicoes.items()
    }
    return chave, dias, c["violacoes"]


with ThreadPoolExecutor(3) as grupo:
    feitos = list(grupo.map(calcular, FABRICAS))
if any(v for _, _, v in feitos):
    sys.exit("Há violação num exemplo. Nada foi gravado.")
PRONTOS.write_text(
    json.dumps({c: d for c, d, _ in feitos}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
)
