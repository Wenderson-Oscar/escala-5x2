from datetime import date

import pytest

from escala.auditoria import conferir
from escala.em_ordem import escalar_em_ordem
from escala.exemplos import FABRICAS, montar, pronta
from escala.modelos import Plano, Posto
from escala.solver import resolver


@pytest.fixture(params=FABRICAS)
def exemplo(request):
    return request.param, Plano(**montar(request.param, date(2026, 12, 25)))


def test_escala_pronta_do_exemplo_cobre_tudo_e_nao_quebra_regra(exemplo):
    chave, plano = exemplo
    escala = {
        p: {date.fromisoformat(d): Posto(**x) for d, x in dias.items()} for p, dias in pronta(chave, plano).items()
    }
    c = conferir(plano, escala)
    assert c["violacoes"] == [] and c["resumo"]["vazios"] == 0


def test_em_ordem_respeita_as_regras_e_a_otimizada_nao_perde_dela(exemplo):
    _, plano = exemplo
    em_ordem = escalar_em_ordem(plano)
    antes = conferir(plano, plano.recortar(em_ordem))
    assert antes["violacoes"] == []
    depois = conferir(plano, resolver(plano, segundos=6, trabalhadores=2, partida=em_ordem).atribuicoes)
    assert depois["violacoes"] == []
    assert depois["resumo"]["vazios"] <= antes["resumo"]["vazios"]


def test_sem_tempo_de_calculo_a_partida_e_a_resposta(exemplo):
    _, plano = exemplo
    em_ordem = escalar_em_ordem(plano)
    escala = resolver(plano, segundos=0.01, trabalhadores=1, partida=em_ordem).atribuicoes
    c = conferir(plano, escala)
    assert c["violacoes"] == []
    assert c["resumo"]["vazios"] <= conferir(plano, plano.recortar(em_ordem))["resumo"]["vazios"]
