"""O histórico muda quem trabalha, nunca o que é permitido."""

from datetime import timedelta

import pytest
from apoio import TODO_DIA, calcular, dia, escala, pessoa, plano, quebradas, vazios

from escala.auditoria import conferir
from escala.historico import a_frente

SEM_REFORCO = {"completar_carga": False}


def conta(domingos=(0, 0), noites=(0, 0), feriados=(0, 0)) -> dict:
    return {
        t: {"fez": f, "podia": p}
        for t, (f, p) in zip(("domingos", "noites", "feriados"), (domingos, noites, feriados), strict=True)
    }


def test_domingo_vai_para_quem_fez_menos():
    so_domingo = {"manha": [0, 0, 0, 0, 0, 0, 1]}
    for cansado, descansado in (("p0", "p1"), ("p1", "p0")):
        antes = {cansado: conta(domingos=(20, 40)), descansado: conta(domingos=(5, 40))}
        e = calcular(plano(so_domingo, 2, historico=antes, regras=SEM_REFORCO))
        assert list(e[descansado]) == [dia(6)] and not e[cansado]


def test_noite_e_feriado_tambem():
    noite = {"noite": [1, 0, 0, 0, 0, 0, 0]}
    antes = {"p0": conta(noites=(60, 200)), "p1": conta(noites=(10, 200))}
    e = calcular(plano(noite, 2, historico=antes, regras=SEM_REFORCO))
    assert e["p1"] and not e["p0"]
    antes = {"p0": conta(feriados=(5, 8)), "p1": conta(feriados=(1, 8))}
    segunda = {"manha": [1, 0, 0, 0, 0, 0, 0]}
    e = calcular(plano(segunda, 2, historico=antes, feriados=[dia(0)], regras=SEM_REFORCO))
    assert e["p1"] and not e["p0"]


def test_quem_acabou_de_entrar_nao_paga_pelos_outros():
    antes = {"p0": conta(domingos=(20, 40)), "p1": conta(domingos=(20, 40)), "p2": conta(domingos=(1, 2))}
    saldo = a_frente(plano({"manha": TODO_DIA}, 4, historico=antes))["domingos"]
    assert max(saldo.values()) - min(saldo.values()) < 0.1  # p3 nem aparece no histórico


def test_historico_nao_deixa_vaga_vazia():
    antes = {"p0": conta(domingos=(40, 40), noites=(200, 200)), "p1": conta(domingos=(0, 40), noites=(0, 200))}
    p = plano({"manha": [1, 1, 1, 1, 1, 1, 1]}, 2, semanas=2, historico=antes)
    e = calcular(p)
    assert vazios(p, e) == 0 and not quebradas(p, e)


def test_mes_comecado_so_calcula_os_dias_que_faltam():
    # Segunda a quinta já aconteceram: sobra um dia de trabalho na semana, e não os cinco.
    feitos = {"p0": {dia(n): "manha" for n in range(4)}}
    p = plano({"manha": TODO_DIA}, 1, semanas=2, desde=dia(4), anterior=feitos)
    e = calcular(p)
    assert min(e["p0"]) >= dia(4)
    assert len([d for d in e["p0"] if d <= dia(6)]) == 1
    junto = escala(p0={**dict.fromkeys(range(4), "manha"), **{(d - dia(0)).days: "manha" for d in e["p0"]}})
    inteiro = plano({"manha": TODO_DIA}, 1, semanas=2)
    assert not quebradas(inteiro, junto)


def test_dia_de_fora_do_periodo_e_recusado():
    with pytest.raises(ValueError, match="fora do período"):
        plano({"manha": TODO_DIA}, desde=dia(0) + timedelta(days=30))


def test_a_conferencia_conta_feriado_trabalhado():
    p = plano({"manha": TODO_DIA}, [pessoa(0)], feriados=[dia(1), dia(3)])
    assert conferir(p, escala(p0={0: "manha", 1: "manha"}))["pessoas"]["p0"]["feriados"] == 1
