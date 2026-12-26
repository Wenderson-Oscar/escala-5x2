from datetime import date, timedelta

from escala.auditoria import conferir
from escala.modelos import Plano, Posto
from escala.solver import resolver

SEGUNDA = date(2027, 1, 11)
TURNOS = {
    "manha": ("06:00", "15:00", 60),
    "tarde": ("13:00", "22:00", 60),
    "noite": ("22:00", "06:00", 60),
    "longo": ("08:00", "19:00", 60),
}


def dia(n: int) -> date:
    return SEGUNDA + timedelta(days=n)


def pessoa(i: int, **k) -> dict:
    return {"id": f"p{i}", "nome": f"Pessoa {i}", "funcoes": ["Geral"], **k}


def plano(necessidade: dict[str, list[int]], pessoas=1, semanas=1, regras=None, **k) -> Plano:
    """`necessidade` é turno -> gente pedida de segunda a domingo, na função Geral."""
    equipe = [pessoa(i) for i in range(pessoas)] if isinstance(pessoas, int) else pessoas
    turnos = [{"id": t, "nome": t, "inicio": i, "fim": f, "intervalo": p} for t, (i, f, p) in TURNOS.items()]
    base = {"inicio": SEGUNDA, "semanas": semanas, "turnos": turnos, "pessoas": equipe, **k}
    return Plano(**base, necessidade={"Geral": necessidade}, regras=regras or {})


def calcular(p: Plano, **k):
    return resolver(p, segundos=8, paciencia=1.5, trabalhadores=2, **k).atribuicoes


def escala(**postos: dict[int, str]):
    """escala(p0={0: "manha"}) -> a pessoa p0 no turno da manhã do dia 0."""
    return {p: {dia(n): Posto(turno=t, funcao="Geral") for n, t in dias.items()} for p, dias in postos.items()}


def quebradas(p: Plano, e) -> set[str]:
    return {v["regra"] for v in conferir(p, e)["violacoes"]}


def vazios(p: Plano, e) -> int:
    return conferir(p, e)["resumo"]["vazios"]


TODO_DIA = [1] * 7
