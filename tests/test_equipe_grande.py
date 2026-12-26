"""Equipes grandes: de onde o cálculo parte, quanto tempo leva e o que sai."""

import pytest
from apoio import SEGUNDA, dia, pessoa, plano

from escala.auditoria import conferir
from escala.em_ordem import escalar_em_ordem, melhor_partida
from escala.modelos import Plano, Posto
from escala.solver import resolver, tempo_de_calculo


def equipe(n: int, por_dia: int) -> Plano:
    """24 h por dia, com férias, turnos restritos e gente que não trabalha no domingo."""
    gente = []
    for i in range(n):
        extra = {}
        if i % 7 == 0:
            extra["turnos"] = ["manha", "tarde"]
        if i % 11 == 0:
            extra["ausencias"] = [{"de": dia(3), "ate": dia(9)}]
        if i % 13 == 0:
            extra["dias_indisponiveis"] = ["dom"]
        gente.append(pessoa(i, **extra))
    return plano({t: [por_dia] * 7 for t in ("manha", "tarde", "noite")}, gente, semanas=2)


def vazias(p, e) -> int:
    c = conferir(p, p.recortar(e))
    assert c["violacoes"] == []
    return c["resumo"]["vazios"]


@pytest.mark.parametrize(("n", "por_dia"), [(60, 12), (500, 100)])
def test_a_partida_respeita_as_regras_e_deixa_menos_vagas_vazias_do_que_a_planilha(n, por_dia):
    p = equipe(n, por_dia)
    em_ordem = escalar_em_ordem(p)
    antes = vazias(p, em_ordem)
    assert antes > 0
    assert vazias(p, melhor_partida(p, em_ordem)) < antes / 2


def test_cobre_todas_as_vagas_de_uma_equipe_grande():
    p = equipe(120, 24)
    r = resolver(p, segundos=15, trabalhadores=4, partida=escalar_em_ordem(p))
    assert vazias(p, r.atribuicoes) == 0


def test_a_busca_so_de_vagas_nao_perde_o_ajuste_feito_a_mao():
    p = equipe(60, 12)
    ajustes = {"p1": {dia(0): None, dia(1): Posto(turno="noite", funcao="Geral")}}
    e = resolver(p, segundos=10, trabalhadores=4, partida=escalar_em_ordem(p), ajustes=ajustes).atribuicoes
    assert dia(0) not in e["p1"] and e["p1"][dia(1)].turno == "noite"


def test_o_tempo_acompanha_o_tamanho_da_equipe():
    def tempo(n):
        return tempo_de_calculo(
            Plano(inicio=SEGUNDA.replace(day=1), mensal=True, pessoas=[pessoa(i) for i in range(n)])
        )

    assert tempo(3) == 20
    assert 50 < tempo(200) < 80 and 140 < tempo(500) <= 180


def test_mais_de_500_pessoas_e_recusado():
    with pytest.raises(ValueError, match="pessoas"):
        Plano(inicio=SEGUNDA, pessoas=[pessoa(i) for i in range(501)])
