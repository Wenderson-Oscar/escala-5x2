"""O período mensal: do dia 1 ao último, com semanas cortadas nas pontas."""

from datetime import date, timedelta

import pytest
from apoio import calcular, plano, quebradas, vazios

from escala.auditoria import conferir
from escala.em_ordem import escalar_em_ordem
from escala.exemplos import FABRICAS, montar, pronta
from escala.modelos import Plano, Posto

UTEIS = [1, 1, 1, 1, 1, 0, 0]


def mes(ano, numero, necessidade, pessoas=1, **k) -> Plano:
    return plano(necessidade, pessoas, inicio=date(ano, numero, 1), mensal=True, **k)


def virada(p: Plano, e, seguinte: date) -> dict:
    return {i: {d: x.turno for d, x in dias.items() if d >= seguinte - timedelta(14)} for i, dias in e.items()}


@pytest.mark.parametrize(
    ("ano", "numero", "dias", "semanas"), [(2027, 1, 31, 5), (2027, 2, 28, 4), (2028, 2, 29, 5), (2027, 8, 31, 6)]
)
def test_o_mes_vai_do_dia_1_ao_ultimo(ano, numero, dias, semanas):
    p = mes(ano, numero, {})
    assert (p.calendario[0].day, len(p.calendario), len(p.semanas_civis)) == (1, dias, semanas)
    assert all(s[0].weekday() == 0 and len(s) == 7 for s in p.semanas_civis)


def test_mes_que_nao_comeca_no_dia_1_e_recusado():
    with pytest.raises(ValueError, match="dia 1"):
        plano({}, inicio=date(2027, 1, 4), mensal=True)


def test_o_resultado_so_tem_dias_do_mes():
    p = mes(2027, 1, {"manha": [1] * 7}, 2)
    e = calcular(p, partida=escalar_em_ordem(p))
    assert {d for dias in e.values() for d in dias} <= set(p.calendario)
    assert quebradas(p, e) == set() and vazios(p, e) == 0


def test_o_fim_do_mes_deixa_gente_para_a_semana_seguinte():
    """Abril de 2027 acaba numa sexta: quem trabalhou de segunda a sexta não cobre o fim de semana de maio."""
    p = mes(2027, 4, {"manha": [1] * 7}, 2)
    abril = calcular(p)
    maio = mes(2027, 5, {"manha": [1] * 7}, 2, anterior=virada(p, abril, date(2027, 5, 1)))
    e = calcular(maio)
    assert quebradas(maio, e) == set() and vazios(maio, e) == 0


def test_dias_do_mes_anterior_contam_na_primeira_semana():
    # 01/01/2027 é sexta. De segunda a quinta já foram quatro dias: só cabe mais um.
    passado = {"p0": {date(2026, 12, 28) + timedelta(i): "manha" for i in range(4)}}
    p = mes(2027, 1, {"manha": [1] * 7}, anterior=passado)
    e = calcular(p)
    assert sum(d <= date(2027, 1, 3) for d in e["p0"]) == 1 and quebradas(p, e) == set()
    demais = {"p0": {date(2027, 1, d): Posto(turno="manha", funcao="Geral") for d in (1, 2)}}
    assert "Folgas da semana" in quebradas(p, demais)


def test_semana_ja_estourada_no_mes_anterior_nao_trava_o_calculo():
    # Agosto de 2027 começa num domingo, e a pessoa já trabalhou os seis dias antes dele.
    passado = {"p0": {date(2027, 7, 26) + timedelta(i): "manha" for i in range(6)}}
    regra = [{"tipo": "maximo_no_turno", "id": "r", "turno": "manha", "vezes": 5}]
    p = mes(2027, 8, {"manha": [1] * 7}, anterior=passado, regras_da_equipe=regra)
    e = calcular(p)
    assert date(2027, 8, 1) not in e["p0"] and e["p0"] and quebradas(p, e) == set()


def test_hora_extra_da_semana_cortada_nao_conta_duas_vezes():
    # "longo" tem 10 h: 1h36 de extra por dia. Em dezembro foram dois dias, em janeiro mais um.
    passado = {"p0": {date(2026, 12, 28): "longo", date(2026, 12, 29): "longo"}}
    p = mes(2027, 1, {"longo": UTEIS}, anterior=passado, regras={"extra_semanal_max_min": 600})
    c = conferir(p, {"p0": {date(2027, 1, 1): Posto(turno="longo", funcao="Geral")}})
    assert c["resumo"]["extra"] == 96
    semanas = c["pessoas"]["p0"]["semanas"]
    assert semanas[0]["limite"] is None and semanas[1]["limite"] == 42 * 60


@pytest.mark.parametrize("chave", [c for c in FABRICAS if montar(c, date(2026, 12, 25))["mensal"]])
def test_exemplo_mensal_vale_em_qualquer_mes(chave):
    for i in range(1, 25):
        p = Plano(**montar(chave, date(2026 + i // 12, i % 12 + 1, 15)))
        escala = {
            quem: {date.fromisoformat(d): Posto(**x) for d, x in dias.items()}
            for quem, dias in pronta(chave, p).items()
        }
        c = conferir(p, escala)
        assert c["violacoes"] == [] and c["resumo"]["vazios"] == 0, p.inicio
