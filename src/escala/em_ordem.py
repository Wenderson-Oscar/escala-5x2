"""Escalas montadas posto por posto, sem otimizar.

`escalar_em_ordem` é a referência de comparação: como se faz na planilha.
`melhor_partida` é de onde o cálculo começa. Numa equipe grande, começar bem vale mais do que calcular por mais tempo.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta

from .historico import a_frente
from .modelos import DIA, Atribuicoes, Pessoa, Plano, Posto


def _pode(plano: Plano, p: Pessoa, dia: date, turno: str, feitos: dict[date, str], todos: Atribuicoes) -> bool:
    r = plano.regras
    if dia in feitos or p.impedimento(dia) or (p.turnos is not None and turno not in p.turnos):
        return False
    if not plano.turno_cabe_no_dia(turno, dia):
        return False

    anterior = next((dia - timedelta(days=i) for i in range(1, 15) if dia - timedelta(days=i) in feitos), None)
    if anterior:
        dias = (dia - anterior).days
        pausa = dias * DIA + plano.turno[turno].comeca - plano.turno[feitos[anterior]].termina
        if pausa < r.folga_min(dias - 1):
            return False
    if all(dia - timedelta(days=i) in feitos for i in range(1, r.dias_seguidos_max + 1)):
        return False
    if dia.weekday() == 6 and all(dia - timedelta(days=7 * i) in feitos for i in range(1, r.domingos_seguidos_max + 1)):
        return False

    segunda = dia - timedelta(days=dia.weekday())
    semana = {d: feitos[d] for i in range(dia.weekday()) if (d := segunda + timedelta(days=i)) in feitos}
    semana[dia] = turno
    if len(semana) > 7 - r.folgas_por_semana:
        return False
    limite = min(p.carga_min, r.semanal(segunda + timedelta(days=6)))
    feito = sum(plano.trabalho(t) for t in semana.values())
    por_dia = sum(max(0, plano.trabalho(t) - r.diaria(d)) for d, t in semana.items())
    if max(feito - limite, por_dia) > r.extra_semanal_max_min:
        return False

    for regra in plano.regras_da_equipe:
        if regra.tipo == "maximo_no_turno" and list(semana.values()).count(regra.turno) > regra.vezes:
            return False
        ontem = feitos.get(dia - timedelta(days=1))
        if regra.tipo == "folga_depois" and ontem == regra.turno != turno:
            return False
        if regra.tipo == "nao_juntos" and p.id in regra.pessoas:
            outra = next(i for i in regra.pessoas if i != p.id)
            posto = todos.get(outra, {}).get(dia)
            if posto and posto.turno == turno:
                return False
    return True


def escalar_em_ordem(plano: Plano) -> Atribuicoes:
    """Pega cada posto na ordem do dia e entrega à primeira pessoa que pode. Respeita as mesmas regras.

    Cobre o horizonte do cálculo. Para mostrar ou conferir, use `plano.recortar`.
    """
    escala: Atribuicoes = {p.id: {} for p in plano.pessoas}
    feitos = {p.id: plano.passado(p.id) for p in plano.pessoas}
    for dia in plano.horizonte:
        pedidos = sorted(plano.pedidos(dia).items(), key=lambda i: (plano.turno[i[0][0]].comeca, i[0]))
        for (turno, funcao), pede in pedidos:
            for p in plano.pessoas:
                if not pede:
                    break
                if funcao in p.funcoes and _pode(plano, p, dia, turno, feitos[p.id], escala):
                    escala[p.id][dia] = Posto(turno=turno, funcao=funcao)
                    feitos[p.id][dia] = turno
                    pede -= 1
    return escala


def distribuir(plano: Plano, manter_turno: bool) -> Atribuicoes:
    """Como `escalar_em_ordem`, mas entrega cada posto a quem trabalhou menos na semana.

    Começa pelas funções que menos gente faz, e guarda quem faz várias para quando precisar.
    """
    escala: Atribuicoes = {p.id: {} for p in plano.pessoas}
    feitos = {p.id: plano.passado(p.id) for p in plano.pessoas}
    ultimo = {p: turnos[max(turnos)] for p, turnos in feitos.items() if turnos}
    fins_de_semana: Counter[str] = Counter()
    quem_faz = Counter(f for p in plano.pessoas for f in p.funcoes)
    frente = a_frente(plano)
    for dia in plano.horizonte:
        ontem = dia - timedelta(days=1)
        fim_de_semana = dia.weekday() >= 5
        da_semana = [dia - timedelta(days=i) for i in range(1, dia.weekday() + 1)]
        # Quanto menor a nota, antes a pessoa é chamada.
        nota = {}
        for p in plano.pessoas:
            dias = feitos[p.id]
            nota[p.id] = sum(d in dias for d in da_semana) + len(p.funcoes) - 0.5 * (ontem in dias)
            if manter_turno and fim_de_semana:
                nota[p.id] += fins_de_semana[p.id]
            for tipo, vale in (("domingos", dia.weekday() == 6), ("feriados", dia in plano.feriados)):
                nota[p.id] += 0.5 * frente[tipo].get(p.id, 0) * vale
        pedidos = sorted(
            plano.pedidos(dia).items(), key=lambda i: (quem_faz[i[0][1]], plano.turno[i[0][0]].comeca, i[0])
        )
        for (turno, funcao), pede in pedidos:
            troca = {p for p, t in ultimo.items() if t != turno} if manter_turno else set()
            noites = frente["noites"] if plano.turno[turno].da_noite else {}
            fila = [
                (nota[p.id] + 5 * (p.id in troca) + 0.5 * noites.get(p.id, 0), i)
                for i, p in enumerate(plano.pessoas)
                if funcao in p.funcoes
            ]
            for _, i in sorted(fila):
                p = plano.pessoas[i]
                if not pede:
                    break
                if _pode(plano, p, dia, turno, feitos[p.id], escala):
                    escala[p.id][dia] = Posto(turno=turno, funcao=funcao)
                    feitos[p.id][dia] = ultimo[p.id] = turno
                    fins_de_semana[p.id] += fim_de_semana
                    pede -= 1
    return escala


def _vagas_vazias(plano: Plano, escala: Atribuicoes) -> tuple[int, int]:
    """No período e no horizonte inteiro do cálculo."""
    presentes = Counter((d, x.turno, x.funcao) for postos in escala.values() for d, x in postos.items())
    visiveis = set(plano.calendario)
    no_periodo = total = 0
    for d in plano.horizonte:
        vazias = sum(max(0, pede - presentes[d, *posto]) for posto, pede in plano.pedidos(d).items())
        total += vazias
        no_periodo += vazias if d in visiveis else 0
    return no_periodo, total


def melhor_partida(plano: Plano, em_ordem: Atribuicoes) -> Atribuicoes:
    """A que deixa menos vagas vazias. No empate fica a distribuída por igual, que é mais confortável."""
    candidatas = [distribuir(plano, manter_turno=True), distribuir(plano, manter_turno=False), em_ordem]
    return min(candidatas, key=lambda e: _vagas_vazias(plano, e))
