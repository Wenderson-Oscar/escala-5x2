"""O que a lei fixa, com a fonte. Conferido em 25/12/2026.

A tela de regras é montada a partir de CAMPOS: rótulo, unidade, limite legal e referência moram só aqui.
"""

from __future__ import annotations

from datetime import date

ETAPA_42H = date(2026, 12, 16)
ETAPA_40H = date(2027, 12, 16)

EC_141 = "https://www2.camara.leg.br/legin/fed/emecon/2026/emendaconstitucional-141-16-outubro-2026-800062-publicacaooriginal-181622-pl.html"
CLT = "https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm"
PORTARIA_2041 = "https://www.lex.com.br/portaria-mte-no-2-041-de-19-de-novembro-de-2026/"
LEI_10101 = "https://www.planalto.gov.br/ccivil_03/leis/l10101.htm"


def teto_semanal_min(dia: date) -> int:
    """Duração normal máxima da semana (EC 141/2026, art. 6º)."""
    if dia >= ETAPA_40H:
        return 40 * 60
    return 42 * 60 if dia >= ETAPA_42H else 44 * 60


def teto_diario_min(dia: date) -> int:
    """8 h por dia. Até 15/12/2027 o STF admite 8h24 em cinco dias, sem adicional pelos 24 minutos."""
    return 8 * 60 + 24 if ETAPA_42H <= dia < ETAPA_40H else 8 * 60


# sentido: "max" = passar do limite legal afrouxa a regra; "min" = ficar abaixo dele afrouxa.
CAMPOS = [
    {
        "campo": "jornada_semanal_min",
        "grupo": "Jornada",
        "rotulo": "Jornada normal por semana",
        "ajuda": "Vale o menor entre este limite e a carga horária de cada pessoa.",
        "tipo": "horas",
        "automatico": "42 h até 15/12/2027 e 40 h a partir de 16/12/2027",
        "limite": 42 * 60,
        "limite_depois": {"de": ETAPA_40H.isoformat(), "limite": 40 * 60},
        "sentido": "max",
        "fonte": "EC 141/2026, art. 6º",
        "link": EC_141,
    },
    {
        "campo": "jornada_diaria_min",
        "grupo": "Jornada",
        "rotulo": "Jornada normal por dia",
        "ajuda": "O que passar disso no dia é hora extra. Acordo ou convenção coletiva pode mudar as 8h24.",
        "tipo": "horas",
        "automatico": "8h24 até 15/12/2027 e 8 h depois disso",
        "limite": 8 * 60 + 24,
        "limite_depois": {"de": ETAPA_40H.isoformat(), "limite": 8 * 60},
        "sentido": "max",
        "fonte": "Constituição, art. 7º, XIII, e STF, ADI 8041",
        "link": EC_141,
    },
    {
        "campo": "extra_diaria_max_min",
        "grupo": "Jornada",
        "rotulo": "Hora extra por dia, no máximo",
        "ajuda": "Turno que passa da jornada normal mais este limite não entra na escala.",
        "tipo": "horas",
        "limite": 120,
        "sentido": "max",
        "fonte": "CLT, art. 59",
        "link": CLT,
    },
    {
        "campo": "extra_semanal_max_min",
        "grupo": "Jornada",
        "rotulo": "Hora extra por semana, no máximo",
        "ajuda": "Só é usada para cobrir um turno que ficaria sem gente.",
        "tipo": "horas",
        "limite": 600,
        "sentido": "max",
        "fonte": "2 h por dia em 5 dias (CLT, art. 59)",
        "link": CLT,
    },
    {
        "campo": "hora_noturna_reduzida",
        "grupo": "Jornada",
        "rotulo": "Hora noturna reduzida",
        "ajuda": "Das 22h às 5h, cada 52min30s conta como 1 hora. Num turno da noite, vale também depois das 5h.",
        "tipo": "liga",
        "limite": True,
        "fonte": "CLT, art. 73, §§ 1º e 5º",
        "link": CLT,
    },
    {
        "campo": "folgas_por_semana",
        "grupo": "Descanso",
        "rotulo": "Folgas por semana",
        "ajuda": "De segunda a domingo. Cada folga dura 24 h, somadas ao descanso entre jornadas.",
        "tipo": "numero",
        "min": 1,
        "max": 5,
        "limite": 2,
        "sentido": "min",
        "fonte": "Constituição, art. 7º, XV, e Portaria MTE 2.041/2026, art. 4º",
        "link": PORTARIA_2041,
    },
    {
        "campo": "descanso_entre_jornadas_min",
        "grupo": "Descanso",
        "rotulo": "Descanso entre um dia e o outro",
        "ajuda": "Do fim de um turno ao começo do seguinte.",
        "tipo": "horas",
        "limite": 660,
        "sentido": "min",
        "fonte": "CLT, art. 66",
        "link": CLT,
    },
    {
        "campo": "dias_seguidos_max",
        "grupo": "Descanso",
        "rotulo": "Dias seguidos de trabalho, no máximo",
        "ajuda": "Vale também na virada de uma semana para a outra.",
        "tipo": "numero",
        "min": 1,
        "max": 12,
        "limite": 6,
        "sentido": "max",
        "fonte": "Portaria MTE 2.041/2026, art. 4º, e TST, OJ 410",
        "link": PORTARIA_2041,
    },
    {
        "campo": "domingos_seguidos_max",
        "grupo": "Descanso",
        "rotulo": "Domingos seguidos de trabalho, no máximo",
        "ajuda": "Com 2, a pessoa folga pelo menos um domingo a cada três.",
        "tipo": "numero",
        "min": 0,
        "max": 6,
        "limite": 2,
        "sentido": "max",
        "fonte": "Lei 10.101/2000, art. 6º (comércio)",
        "link": LEI_10101,
    },
    {
        "campo": "completar_carga",
        "grupo": "Preferências",
        "rotulo": "Completar a carga horária de todos",
        "ajuda": "Quem sobra entra como reforço num turno. Desligado, a pessoa só é escalada onde falta gente.",
        "tipo": "liga",
    },
]
