"""Equipes fictícias para abrir o programa já com uma escala na tela."""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from .modelos import Plano

PRONTOS = Path(__file__).parent / "exemplos_prontos.json"


def _pessoa(i: int, nome: str, funcoes: str, **extra) -> dict:
    return {
        "id": f"p{i}",
        "nome": nome,
        "funcoes": funcoes.split("|"),
        "carga_semanal": 42,
        "turnos": None,
        "dias_indisponiveis": [],
        "ausencias": [],
        "validade_documento": None,
        **extra,
    }


def _turno(id_: str, nome: str, inicio: str, fim: str, intervalo: int = 60) -> dict:
    return {"id": id_, "nome": nome, "inicio": inicio, "fim": fim, "intervalo": intervalo}


def _loja(dia) -> dict:
    cheio = ["abertura", "meio", "fechamento"]
    equipe = [
        ("Alice Prado", "Vendas"),
        ("Bento Torres", "Vendas"),
        ("Cecília Amaral", "Vendas", {"ausencias": [{"de": dia(7), "ate": dia(13), "motivo": "férias"}]}),
        ("Davi Nunes", "Vendas"),
        ("Elisa Rocha", "Vendas|Caixa"),
        ("Fábio Lins", "Vendas"),
        ("Gabriela Paes", "Vendas", {"dias_indisponiveis": ["dom"]}),
        ("Heitor Dutra", "Vendas"),
        ("Íris Mattos", "Vendas"),
        ("João Freitas", "Vendas|Estoque"),
        ("Karina Assis", "Caixa"),
        ("Lucas Moraes", "Caixa"),
        ("Marina Teles", "Caixa"),
        ("Nilo Braga", "Caixa|Vendas"),
        ("Olívia Reis", "Estoque"),
        ("Paulo Viana", "Estoque|Vendas"),
        ("Rita Campos", "Vendas", {"carga_semanal": 30, "turnos": ["parcial"]}),
        ("Saulo Neves", "Vendas", {"carga_semanal": 30, "turnos": ["parcial"], "dias_indisponiveis": ["qua"]}),
    ]
    pessoas = [
        _pessoa(i, nome, f, **{"turnos": cheio, **(resto[0] if resto else {})})
        for i, (nome, f, *resto) in enumerate(equipe, 1)
    ]
    return {
        "nome": "Loja de shopping",
        "mensal": True,
        "funcoes": ["Vendas", "Caixa", "Estoque"],
        "turnos": [
            _turno("abertura", "Abertura", "09:00", "18:24"),
            _turno("meio", "Intermediário", "11:00", "20:24"),
            _turno("fechamento", "Fechamento", "12:36", "22:00"),
            _turno("parcial", "Meio período", "16:00", "22:00", 15),
        ],
        "pessoas": pessoas,
        "necessidade": {
            "Vendas": {
                "abertura": [2, 2, 2, 2, 2, 3, 2],
                "meio": [1, 1, 1, 1, 2, 2, 1],
                "fechamento": [2, 2, 2, 2, 3, 3, 2],
                "parcial": [1, 1, 1, 1, 1, 2, 1],
            },
            "Caixa": {"abertura": [1, 1, 1, 1, 1, 1, 1], "fechamento": [1, 1, 1, 1, 1, 2, 1]},
            "Estoque": {"abertura": [1, 1, 1, 1, 1, 1, 0]},
        },
        "regras_da_equipe": [],
    }


def _transporte(dia) -> dict:
    cnh = {"validade_documento": dia(400)}
    equipe = [
        ("Alceu Prado", "Motorista", cnh),
        ("Bianca Torres", "Motorista", cnh),
        ("Celso Amaral", "Motorista", {**cnh, "ausencias": [{"de": dia(0), "ate": dia(6), "motivo": "férias"}]}),
        ("Dalva Nunes", "Motorista", cnh),
        ("Edson Rocha", "Motorista", cnh),
        ("Fátima Lins", "Motorista", {"validade_documento": dia(16)}),
        ("Gilson Paes", "Motorista", cnh),
        ("Helena Dutra", "Motorista", {**cnh, "turnos": ["manha", "tarde"]}),
        ("Ivo Mattos", "Motorista", cnh),
        ("Joana Freitas", "Motorista", cnh),
        ("Kleber Assis", "Motorista", {**cnh, "turnos": ["noite"]}),
        ("Lúcia Moraes", "Motorista", {**cnh, "turnos": ["noite", "tarde"]}),
        ("Mauro Teles", "Motorista|Fiscal", cnh),
        ("Neide Braga", "Fiscal", {}),
        ("Otávio Reis", "Fiscal", {}),
        ("Paula Viana", "Fiscal", {"dias_indisponiveis": ["sab"]}),
    ]
    return {
        "nome": "Transporte de passageiros",
        "semanas": 2,
        "funcoes": ["Motorista", "Fiscal"],
        "turnos": [
            _turno("manha", "Manhã", "05:00", "14:24"),
            _turno("tarde", "Tarde", "13:00", "22:00"),
            _turno("noite", "Noite", "22:00", "06:00"),
        ],
        "pessoas": [_pessoa(i, n, f, **resto) for i, (n, f, resto) in enumerate(equipe, 1)],
        "necessidade": {
            "Motorista": {
                "manha": [4, 4, 4, 4, 4, 2, 2],
                "tarde": [3, 3, 3, 3, 3, 2, 1],
                "noite": [1, 1, 1, 1, 1, 1, 1],
            },
            "Fiscal": {"manha": [1, 1, 1, 1, 1, 1, 0], "tarde": [1, 1, 1, 1, 1, 0, 0]},
        },
        "regras_da_equipe": [{"tipo": "folga_depois", "id": "r1", "turno": "noite"}],
    }


def _aeroporto(dia) -> dict:
    nomes = [
        "Adriana Melo",
        "Bernardo Pires",
        "Camila Duarte",
        "Diego Farias",
        "Estela Nogueira",
        "Felipe Barros",
        "Giovana Leal",
        "Hugo Sales",
        "Isabela Porto",
        "Jonas Meireles",
        "Kátia Rangel",
        "Leandro Cunha",
        "Mirela Antunes",
        "Natan Queiroz",
        "Otília Serra",
        "Pedro Valente",
        "Quésia Ramos",
        "Rafael Godoy",
        "Sabrina Luz",
        "Tiago Bastos",
        "Úrsula Peixoto",
        "Vitor Aguiar",
        "Wanda Coelho",
        "Yuri Salles",
    ]
    funcoes = ["Check-in"] * 11 + ["Rampa"] * 9 + ["Liderança"] * 4
    extras = {
        1: {"ausencias": [{"de": dia(5), "ate": dia(6), "motivo": "curso"}]},
        4: {"turnos": ["manha", "tarde"]},
        8: {"carga_semanal": 36},
        13: {"validade_documento": dia(200)},
        15: {"ausencias": [{"de": dia(14), "ate": dia(27), "motivo": "férias"}]},
    }
    return {
        "nome": "Aeroporto, equipe de solo",
        "mensal": True,
        "funcoes": ["Check-in", "Rampa", "Liderança"],
        "turnos": [
            _turno("manha", "Manhã", "05:00", "14:24"),
            _turno("tarde", "Tarde", "13:00", "22:00"),
            _turno("madrugada", "Madrugada", "22:00", "06:00"),
        ],
        "pessoas": [
            _pessoa(i, n, f, **extras.get(i, {})) for i, (n, f) in enumerate(zip(nomes, funcoes, strict=True), 1)
        ],
        "necessidade": {
            "Check-in": {"manha": [3] * 7, "tarde": [2, 2, 2, 2, 3, 2, 3], "madrugada": [1] * 7},
            "Rampa": {"manha": [2] * 7, "tarde": [2] * 7, "madrugada": [1] * 7},
            "Liderança": {"manha": [1] * 7, "tarde": [1] * 7},
        },
        "regras_da_equipe": [{"tipo": "maximo_no_turno", "id": "r1", "turno": "madrugada", "vezes": 4}],
    }


FABRICAS = {
    "loja": ("Loja de shopping", "18 pessoas, 4 turnos, um mês", _loja),
    "transporte": ("Transporte de passageiros", "16 pessoas, com CNH e turno da noite, 2 semanas", _transporte),
    "aeroporto": ("Aeroporto, equipe de solo", "24 pessoas, 24 horas por dia, um mês", _aeroporto),
}


def proxima_segunda(hoje: date) -> date:
    return hoje + timedelta(days=7 - hoje.weekday())


SEMANAS_PRONTAS = 6  # o mês mais espalhado toca seis semanas


def inteiro(chave: str, segunda: date) -> dict:
    """O exemplo em semanas inteiras, como é calculado."""
    plano = FABRICAS[chave][2](lambda n: (segunda + timedelta(days=n)).isoformat())
    semanas = SEMANAS_PRONTAS if plano.pop("mensal", False) else plano["semanas"]
    return {**plano, "inicio": segunda.isoformat(), "semanas": semanas}


def montar(chave: str, hoje: date) -> dict:
    """O plano de exemplo: o próximo mês, ou a próxima segunda-feira."""
    inicio = proxima_segunda(hoje)
    if mensal := FABRICAS[chave][2](str).get("mensal", False):
        inicio = (hoje.replace(day=1) + timedelta(days=32)).replace(day=1)
    segunda = inicio - timedelta(days=inicio.weekday())
    # Os dias do mês anterior que completam a primeira semana já vêm escalados.
    anterior = {
        p: {d: x["turno"] for d, x in dias.items() if d < inicio.isoformat()}
        for p, dias in _guardada(chave, segunda).items()
    }
    return {
        **inteiro(chave, segunda),
        "inicio": inicio.isoformat(),
        "mensal": mensal,
        "anterior": {p: dias for p, dias in anterior.items() if dias},
    }


def _guardada(chave: str, segunda: date) -> dict:
    """A escala guardada como dia 0, dia 1... `calcular_exemplos.py` gera o arquivo."""
    if not PRONTOS.exists():
        return {}
    return {
        pessoa: {
            (segunda + timedelta(days=int(n))).isoformat(): {"turno": t, "funcao": f} for n, (t, f) in postos.items()
        }
        for pessoa, postos in json.loads(PRONTOS.read_text(encoding="utf-8")).get(chave, {}).items()
    }


def pronta(chave: str, plano: Plano) -> dict | None:
    """A escala já calculada do exemplo, só com os dias do período."""
    dias = {d.isoformat() for d in plano.calendario}
    guardada = _guardada(chave, plano.semanas_civis[0][0])
    return {p: {d: x for d, x in postos.items() if d in dias} for p, postos in guardada.items()} or None
