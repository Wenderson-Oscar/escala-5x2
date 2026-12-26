"""Cada regra duas vezes: o otimizador a respeita, e a auditoria aponta uma escala que a quebra."""

from datetime import date

import pytest
from apoio import SEGUNDA, TODO_DIA, calcular, dia, escala, pessoa, plano, quebradas, vazios

from escala import lei
from escala.auditoria import conferir, diagnosticar, problemas_se
from escala.modelos import Plano, Posto, Turno

# --- a conta das horas --------------------------------------------------------


def turno(inicio, fim, intervalo=60):
    return Turno(id="t", nome="t", inicio=inicio, fim=fim, intervalo=intervalo)


def test_intervalo_nao_conta_como_trabalho():
    assert turno("08:00", "17:00").trabalho(True) == 480


def test_hora_noturna_vale_52min30():
    noite = turno("22:00", "06:00")
    assert noite.noturno() == 420  # 8 h menos 1 h de intervalo; a hora depois das 5h prorroga a noite
    assert noite.trabalho(False) == 420
    assert noite.trabalho(True) == 480


def test_depois_das_5h_so_e_noite_num_turno_que_e_da_noite():
    assert turno("23:00", "07:00").noturno() == 420
    assert turno("00:00", "08:00", 0).noturno() == 480
    assert turno("03:00", "11:00", 0).noturno() == 120
    assert turno("14:00", "23:00").noturno() == 60


def test_madrugada_que_comeca_depois_da_meia_noite_tambem_e_noturna():
    assert turno("00:00", "05:00", 0).noturno() == 300


def test_limite_da_semana_muda_nas_datas_da_emenda():
    assert lei.teto_semanal_min(date(2026, 12, 15)) == 44 * 60
    assert lei.teto_semanal_min(date(2026, 12, 16)) == 42 * 60
    assert lei.teto_semanal_min(date(2027, 12, 15)) == 42 * 60
    assert lei.teto_semanal_min(date(2027, 12, 16)) == 40 * 60
    assert lei.teto_diario_min(date(2027, 12, 15)) == 504
    assert lei.teto_diario_min(date(2027, 12, 16)) == 480


# --- descanso -----------------------------------------------------------------


def test_onze_horas_entre_um_dia_e_o_outro():
    p = plano({"tarde": [1, 0, 0, 0, 0, 0, 0], "manha": [0, 1, 0, 0, 0, 0, 0]})
    assert vazios(p, calcular(p)) == 1
    assert "Descanso entre jornadas" in quebradas(p, escala(p0={0: "tarde", 1: "manha"}))


def test_uma_folga_soma_24h_as_11h():
    # Sai às 6h de terça e volta às 6h de quarta: 24 h, e o mínimo é 35 h.
    p = plano({"noite": [1, 0, 0, 0, 0, 0, 0], "manha": [0, 0, 1, 0, 0, 0, 0]})
    assert vazios(p, calcular(p)) == 1
    assert "Folga curta" in quebradas(p, escala(p0={0: "noite", 2: "manha"}))


def test_duas_folgas_seguidas_pedem_59h():
    p = plano({"noite": [1, 0, 0, 0, 0, 0, 0], "manha": [0, 0, 0, 1, 0, 0, 0]})
    assert vazios(p, calcular(p)) == 1
    assert "Folgas curtas" in quebradas(p, escala(p0={0: "noite", 3: "manha"}))
    assert not quebradas(p, escala(p0={0: "noite", 4: "manha"}))


def test_duas_folgas_por_semana():
    p = plano({"manha": TODO_DIA})
    e = calcular(p)
    assert len(e["p0"]) == 5 and vazios(p, e) == 2
    assert "Folgas da semana" in quebradas(p, escala(p0=dict.fromkeys(range(6), "manha")))


def test_dias_seguidos_valem_na_virada_da_semana():
    # Folga na segunda e na terça, e depois emenda: 10 dias sem folga, com duas folgas em cada semana.
    p = plano({"manha": TODO_DIA}, semanas=2, regras={"domingos_seguidos_max": 6})
    emendada = escala(p0=dict.fromkeys(range(2, 12), "manha"))
    assert quebradas(p, emendada) == {"Dias seguidos"}
    assert not quebradas(p, calcular(p))


def test_domingos_seguidos():
    so_domingo = [0, 0, 0, 0, 0, 0, 1]
    p = plano({"manha": so_domingo}, semanas=3)
    assert vazios(p, calcular(p)) == 1
    assert quebradas(p, escala(p0={6: "manha", 13: "manha", 20: "manha"})) == {"Domingos"}


def test_o_periodo_anterior_conta_no_descanso_e_nos_dias_seguidos():
    sabado, domingo = dia(-2), dia(-1)
    p = plano({"manha": [1, 0, 0, 0, 0, 0, 0]}, anterior={"p0": {domingo: "tarde"}})
    assert vazios(p, calcular(p)) == 1
    assert "Descanso entre jornadas" in quebradas(p, escala(p0={0: "manha"}))
    antes = {dia(-n): "manha" for n in range(1, 6)}
    p = plano({"manha": [1, 1, 1, 0, 0, 0, 0]}, anterior={"p0": antes})
    assert len(calcular(p)["p0"]) == 2  # seis dias seguidos, contando os cinco de antes
    assert sabado in p.passado("p0")


def test_limite_maior_de_domingos_tambem_vale_na_virada():
    antes = {dia(6 - 7 * n): "manha" for n in range(1, 5)}
    um_domingo = {"manha": [0, 0, 0, 0, 0, 0, 1]}
    p = plano(um_domingo, anterior={"p0": antes}, regras={"domingos_seguidos_max": 4})
    assert vazios(p, calcular(p)) == 1
    assert quebradas(p, escala(p0={6: "manha"})) == {"Domingos"}


def test_dia_da_semana_indisponivel_e_folga_e_ferias_nao():
    fixa = pessoa(0, dias_indisponiveis=["dom"])
    p = plano({"manha": TODO_DIA}, [fixa])
    e = escala(p0=dict.fromkeys(range(5), "manha"))
    assert conferir(p, e)["pessoas"]["p0"]["folgas"] == 2
    ferias = [{"de": str(dia(5)), "ate": str(dia(6)), "motivo": "férias"}]
    p = plano({"manha": TODO_DIA}, [pessoa(0, ausencias=ferias)])
    assert conferir(p, e)["pessoas"]["p0"]["folgas"] == 0


# --- jornada ------------------------------------------------------------------


def test_carga_do_contrato_vale_mais_que_o_teto_da_lei():
    p = plano({"manha": TODO_DIA}, [pessoa(0, carga_semanal=24)], regras={"extra_semanal_max_min": 0})
    assert len(calcular(p)["p0"]) == 3
    assert "Hora extra da semana" in quebradas(p, escala(p0=dict.fromkeys(range(4), "manha")))


def test_hora_extra_so_para_cobrir_buraco():
    pede = {"manha": [1, 1, 1, 1, 0, 0, 0]}
    sozinho = plano(pede, [pessoa(0, carga_semanal=30)])
    e = calcular(sozinho)
    assert vazios(sozinho, e) == 0 and conferir(sozinho, e)["resumo"]["extra"] == 120
    dupla = plano(pede, [pessoa(0, carga_semanal=30), pessoa(1, carga_semanal=30)])
    e = calcular(dupla)
    assert vazios(dupla, e) == 0 and conferir(dupla, e)["resumo"]["extra"] == 0


def test_turno_acima_do_limite_do_dia_nao_entra():
    regras = {"extra_diaria_max_min": 60}  # o turno longo tem 10 h e o limite é 9h24
    p = plano({"longo": [1, 0, 0, 0, 0, 0, 0]}, regras=regras)
    assert vazios(p, calcular(p)) == 1
    assert "Jornada do dia" in quebradas(p, escala(p0={0: "longo"}))
    assert any("não entra na escala" in a["texto"] for a in diagnosticar(p)["avisos"])


def test_intervalo_de_refeicao_menor_que_o_da_clt():
    p = plano({"manha": TODO_DIA})
    p.turnos[0].intervalo = 30
    assert "Intervalo" in quebradas(p, {})


# --- disponibilidade ----------------------------------------------------------


@pytest.mark.parametrize(
    ("limite", "trabalha"),
    [
        ({"ausencias": [{"de": dia(1), "ate": dia(3)}]}, {0, 4}),
        ({"validade_documento": dia(1)}, {0, 1}),
        ({"dias_indisponiveis": ["seg", "ter"]}, {2, 3, 4}),
    ],
)
def test_so_trabalha_quando_pode(limite, trabalha):
    p = plano({"manha": [1, 1, 1, 1, 1, 0, 0]}, [pessoa(0, **limite)])
    assert set(calcular(p)["p0"]) == {dia(n) for n in trabalha}
    assert "Disponibilidade" in quebradas(p, escala(p0=dict.fromkeys(range(5), "manha")))


def test_so_faz_o_turno_e_a_funcao_que_pode():
    p = plano({"manha": [1, 0, 0, 0, 0, 0, 0]}, [pessoa(0, turnos=["tarde"]), pessoa(1, funcoes=["Outra"])])
    assert vazios(p, calcular(p)) == 1
    assert quebradas(p, escala(p0={0: "manha"}, p1={0: "manha"})) == {"Turno", "Função"}


def test_dia_fechado_nao_pede_ninguem():
    p = plano({"manha": TODO_DIA}, 2, dias_fechados=[dia(2)])
    e = calcular(p)
    assert vazios(p, e) == 0 and all(dia(2) not in dias for dias in e.values())


# --- regras da equipe ---------------------------------------------------------


def test_duas_pessoas_que_nao_ficam_no_mesmo_turno():
    regra = {"tipo": "nao_juntos", "id": "r", "pessoas": ["p0", "p1"]}
    p = plano({"manha": [2, 0, 0, 0, 0, 0, 0]}, 2, regras_da_equipe=[regra])
    assert vazios(p, calcular(p)) == 1
    assert quebradas(p, escala(p0={0: "manha"}, p1={0: "manha"})) == {"Regra da equipe"}


def test_maximo_de_vezes_num_turno():
    regra = {"tipo": "maximo_no_turno", "id": "r", "turno": "noite", "vezes": 2}
    p = plano({"noite": [1, 1, 1, 1, 0, 0, 0]}, regras_da_equipe=[regra])
    assert len(calcular(p)["p0"]) == 2
    assert quebradas(p, escala(p0=dict.fromkeys(range(3), "noite"))) == {"Regra da equipe"}


def test_folga_depois_de_um_turno():
    regra = {"tipo": "folga_depois", "id": "r", "turno": "manha"}
    p = plano({"manha": [1, 0, 0, 0, 0, 0, 0], "tarde": [0, 1, 0, 0, 0, 0, 0]}, regras_da_equipe=[regra])
    assert vazios(p, calcular(p)) == 1
    assert quebradas(p, escala(p0={0: "manha", 1: "tarde"})) == {"Regra da equipe"}


# --- preferências, ajustes e opções -------------------------------------------


def test_completar_a_carga_e_opcional():
    pede = {"manha": [1, 1, 1, 1, 1, 0, 0]}
    assert sum(len(d) for d in calcular(plano(pede, 2)).values()) == 10
    economico = plano(pede, 2, regras={"completar_carga": False})
    assert sum(len(d) for d in calcular(economico).values()) == 5


def test_ajuste_a_mao_e_mantido_mas_nao_quebra_regra():
    p = plano({"manha": [1, 1, 1, 1, 1, 0, 0]}, 2, regras={"completar_carga": False})
    posto = Posto(turno="manha", funcao="Geral")
    e = calcular(p, ajustes={"p1": {dia(0): posto, dia(1): None}})
    assert e["p1"][dia(0)] == posto and dia(1) not in e["p1"]
    p = plano({"tarde": [1, 0, 0, 0, 0, 0, 0], "manha": [0, 1, 0, 0, 0, 0, 0]})
    pedido = {"p0": {dia(0): Posto(turno="tarde", funcao="Geral"), dia(1): posto}}
    assert not quebradas(p, calcular(p, ajustes=pedido))


def test_problemas_de_uma_troca_so_lista_o_que_ela_quebra():
    p = plano({"manha": TODO_DIA, "tarde": TODO_DIA})
    atual = escala(p0={0: "tarde"})
    assert problemas_se(p, atual, p.pessoas[0], dia(4), Posto(turno="manha", funcao="Geral")) == []
    ruim = problemas_se(p, atual, p.pessoas[0], dia(1), Posto(turno="manha", funcao="Geral"))
    assert len(ruim) == 1 and ruim[0].startswith("Descanso entre jornadas")


def test_diagnostico_avisa_que_falta_gente():
    p = plano({"manha": TODO_DIA})
    assert diagnosticar(p)["capacidade"]["Geral"] == {"postos": 7, "minimo": 2, "tem": 1}
    assert any("pelo menos 2 pessoas" in a["texto"] for a in diagnosticar(p)["avisos"])


def test_periodo_comeca_na_segunda():
    with pytest.raises(ValueError, match="segunda-feira"):
        Plano(inicio=date(2027, 1, 12), semanas=1)
    assert SEGUNDA.weekday() == 0
