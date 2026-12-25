from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

import pytest

from escala_motoristas.auditoria import auditar, resumir
from escala_motoristas.jornadas import montar_jornada
from escala_motoristas.modelos import ErroDeEntrada, Motorista, Problema, Regras, Viagem, carregar, para_minutos
from escala_motoristas.planilha import escalar_em_ordem
from escala_motoristas.solver import Escala, resolver

SEGUNDA = date(2027, 1, 11)
R = Regras()


def viagem(nome, dia, inicio, fim, linha="A"):
    i, f = para_minutos(inicio), para_minutos(fim)
    return Viagem(f"{nome}{dia}", linha, SEGUNDA + timedelta(days=dia), i, f if f > i else f + 1440)


def problema(viagens, motoristas=1, regras=R, dias=7):
    equipe = tuple(Motorista(f"M{i}", f"Motorista {i}") for i in range(motoristas))
    return Problema(SEGUNDA, dias, equipe, tuple(viagens), regras)


def rapido(p, **k):
    return resolver(p, segundos=5, trabalhadores=4, **k)


def regras_quebradas(p, escala):
    return {v.regra for v in auditar(p, escala)}


# --- conta da jornada ---------------------------------------------------------


def test_espera_curta_conta_e_dupla_pegada_nao():
    curta = montar_jornada([viagem("a", 0, "06:00", "07:00"), viagem("b", 0, "08:30", "09:30")], R)
    longa = montar_jornada([viagem("a", 0, "06:00", "07:00"), viagem("b", 0, "17:00", "18:00")], R)
    assert curta.trabalho == 25 + 60 + 90 + 60
    assert longa.trabalho == 25 + 60 + 60


def test_dupla_pegada_pode_ser_proibida():
    par = [viagem("a", 0, "06:00", "07:00"), viagem("b", 0, "17:00", "18:00")]
    assert montar_jornada(par, replace(R, permite_dupla_pegada=False)) is None


def test_viagens_sobrepostas_nao_formam_jornada():
    assert montar_jornada([viagem("a", 0, "06:00", "07:00"), viagem("b", 0, "07:05", "08:00")], R) is None


# --- o solver respeita cada regra ---------------------------------------------


def test_descanso_de_onze_horas_exige_duas_pessoas():
    viagens = [viagem("noite", 0, "21:00", "23:00"), viagem("cedo", 1, "05:00", "06:00")]
    assert len(rapido(problema(viagens, 1)).descobertas) == 1
    com_dois = rapido(problema(viagens, 2))
    assert not com_dois.descobertas and len(com_dois.atribuicoes) == 2


def test_viagem_que_vira_a_noite_conta_no_descanso_do_dia_seguinte():
    viagens = [viagem("noite", 0, "23:00", "01:00"), viagem("manha", 1, "11:00", "12:00")]
    assert len(rapido(problema(viagens, 1)).descobertas) == 1


def test_duas_folgas_por_semana():
    viagens = [viagem("v", d, "08:00", "09:00") for d in range(7)]
    escala = rapido(problema(viagens, 1))
    assert len(escala.atribuicoes) == 5 and len(escala.descobertas) == 2


def test_documento_vencido_tira_o_motorista_so_depois_da_validade():
    m = Motorista("M0", "Ana", documentos={"CNH": SEGUNDA + timedelta(days=1)})
    viagens = tuple(viagem("v", d, "08:00", "09:00") for d in range(4))
    escala = rapido(Problema(SEGUNDA, 7, (m,), viagens))
    assert sorted(v.dia for v in escala.descobertas) == [SEGUNDA + timedelta(days=d) for d in (2, 3)]


def test_so_faz_linha_que_conhece():
    m = Motorista("M0", "Ana", linhas=frozenset({"B"}))
    escala = rapido(Problema(SEGUNDA, 7, (m,), (viagem("v", 0, "08:00", "09:00", "A"),)))
    assert len(escala.descobertas) == 1


def test_evita_hora_extra_quando_ha_outra_pessoa():
    viagens = [viagem("a", 0, "06:00", "10:00"), viagem("b", 0, "10:30", "15:00")]
    p = problema(viagens, 2)
    assert resumir(p, rapido(p)).extra_min == 0
    sozinho = problema(viagens, 1)
    escala = rapido(sozinho)
    assert not escala.descobertas
    assert resumir(sozinho, escala).extra_min == 9 * 60 + 25 - 8 * 60


# --- o auditor encontra erro de propósito -------------------------------------


def test_auditor_encontra_descanso_curto_e_viagem_repetida():
    a, b = viagem("noite", 0, "21:00", "23:00"), viagem("cedo", 1, "05:00", "06:00")
    p = problema([a, b], 1)
    ruim = Escala({("M0", a.dia): montar_jornada([a], R), ("M0", b.dia): montar_jornada([b], R)}, (b,), "manual")
    assert regras_quebradas(p, ruim) == {"descanso", "cobertura"}


def test_auditor_encontra_semana_sem_folga():
    viagens = [viagem("v", d, "08:00", "09:00") for d in range(7)]
    p = problema(viagens, 1)
    ruim = Escala({("M0", v.dia): montar_jornada([v], R) for v in viagens}, (), "manual")
    assert regras_quebradas(p, ruim) == {"folgas", "dias seguidos"}


# --- o exemplo completo -------------------------------------------------------


def test_exemplo_nao_quebra_regra_e_nao_perde_da_escala_em_ordem():
    p = carregar(Path(__file__).parent.parent / "exemplos/fretamento.json")
    em_ordem = escalar_em_ordem(p)
    assert auditar(p, em_ordem) == []
    escala = rapido(p, partida=em_ordem)
    assert auditar(p, escala) == []
    assert len(escala.descobertas) <= len(em_ordem.descobertas)


def test_sem_tempo_de_calculo_a_partida_e_a_resposta():
    p = carregar(Path(__file__).parent.parent / "exemplos/fretamento.json")
    em_ordem = escalar_em_ordem(p)
    escala = resolver(p, segundos=0.01, trabalhadores=1, partida=em_ordem)
    assert auditar(p, escala) == []
    assert len(escala.descobertas) <= len(em_ordem.descobertas)


def test_entrada_com_periodo_quebrado_explica_o_erro(tmp_path):
    arquivo = tmp_path / "e.json"
    arquivo.write_text('{"inicio":"2027-01-12","dias":7,"motoristas":[],"grade":[]}')
    with pytest.raises(ErroDeEntrada, match="segunda-feira"):
        carregar(arquivo)
