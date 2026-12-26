"""O modelo de otimização (OR-Tools CP-SAT): quem trabalha em qual turno, em cada dia."""

from __future__ import annotations

import os
import threading
import time
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta

from ortools.sat.python import cp_model

from .historico import a_frente
from .modelos import DIA, Atribuicoes, Plano, Posto

# A ordem de grandeza é a prioridade: primeiro cobrir, depois respeitar os ajustes feitos à mão, depois
# evitar hora extra, depois completar a carga horária e, por fim, o conforto.
PESO_FALTA = 100_000
PESO_FALTA_FORA = 20_000  # nos dias que completam a semana e não aparecem no mês
PESO_AJUSTE_PERDIDO = 30_000
PESO_MINUTO_EXTRA = 20
PESO_MINUTO_ABAIXO_DA_CARGA = 2
PESO_DOMINGO_REPETIDO = 300
PESO_REFORCO_CONCENTRADO = 120
PESO_TROCA_DE_TURNO = 80
PESO_FOLGA_SOLTA = 60
PESO_DIA_DESIGUAL = 60
# Por domingo, noite ou feriado que a pessoa já fez a mais que os colegas.
PESO_DO_HISTORICO = {"domingos": 80, "noites": 25, "feriados": 120}


class SemSolucao(RuntimeError):
    """O cálculo terminou sem nenhuma escala."""


@dataclass(frozen=True)
class Resultado:
    atribuicoes: Atribuicoes
    otima: bool
    segundos: float


@dataclass(frozen=True)
class Progresso:
    segundos: float
    faltas: int


class _Acompanha(cp_model.CpSolverSolutionCallback):
    def __init__(self, falta: list, avisar: Callable[[int], None]):
        super().__init__()
        self.falta, self.avisar = falta, avisar
        self.ultima: float | None = None
        self.melhor: tuple[int, float] | None = None

    def on_solution_callback(self) -> None:
        faltas = sum(self.value(v) for v in self.falta)
        # O resto do custo é medido à parte: ao lado de uma vaga vazia, o conforto pareceria não melhorar nunca.
        resto = self.objective_value - PESO_FALTA * faltas
        # Melhora de menos de 0,1% não adia a parada.
        if self.melhor is None or faltas < self.melhor[0] or resto < self.melhor[1] * 0.999:
            self.melhor, self.ultima = (faltas, resto), time.monotonic()
        self.avisar(faltas)


def tempo_de_calculo(plano: Plano) -> float:
    """Segundos de busca pelo tamanho da escala: num mês, 20 s até 57 pessoas, 70 s com 200 e 175 s com 500."""
    casas = len(plano.pessoas) * len(plano.horizonte)
    return 20 + max(0, casas - 2000) / 100


def _modelar(plano: Plano, ajustes: dict[str, dict[date, Posto | None]], conforto: bool = True):
    """Sem `conforto`, só o que manda: vagas cobertas, ajustes à mão e hora extra. É muito mais rápido de resolver."""
    r = plano.regras
    m = cp_model.CpModel()
    cal = plano.horizonte
    visiveis = set(plano.calendario)
    custo = []
    essencial = []
    pedidos = {d: plano.pedidos(d) for d in cal}

    x: dict[tuple[str, date, str, str], cp_model.IntVar] = {}
    no_posto = defaultdict(list)
    no_turno: dict[tuple[str, date], dict[str, list]] = {}
    trabalha = {}
    for p in plano.pessoas:
        for d in cal:
            por_turno = defaultdict(list)
            if not p.impedimento(d):
                for turno, funcao in pedidos[d]:
                    if funcao not in p.funcoes or (p.turnos is not None and turno not in p.turnos):
                        continue
                    if not plano.turno_cabe_no_dia(turno, d):
                        continue
                    var = m.new_bool_var(f"x_{p.id}_{d}_{turno}_{funcao}")
                    x[p.id, d, turno, funcao] = var
                    no_posto[d, turno, funcao].append(var)
                    por_turno[turno].append(var)
            no_turno[p.id, d] = por_turno
            t = trabalha[p.id, d] = m.new_bool_var(f"trabalha_{p.id}_{d}")
            m.add(sum(v for vs in por_turno.values() for v in vs) == t)

    faltas = []
    for d in cal:
        for (turno, funcao), pede in pedidos[d].items():
            # Deixar um posto vazio é caríssimo, mas possível: melhor entregar a escala e apontar o buraco
            # do que responder só "impossível".
            falta = m.new_int_var(0, pede, f"falta_{d}_{turno}_{funcao}")
            postos = no_posto[d, turno, funcao]
            if d in visiveis:
                faltas.append(falta)
            essencial.append((PESO_FALTA if d in visiveis else PESO_FALTA_FORA) * falta)
            if not r.completar_carga:
                m.add(sum(postos) + falta == pede)
                continue
            reforco = m.new_int_var(0, len(postos), f"reforco_{d}_{turno}_{funcao}")
            m.add(sum(postos) + falta - reforco == pede)
            # Do segundo reforço em diante, cada um custa: espalha quem sobra pelos turnos.
            demais = m.new_int_var(0, len(postos), f"demais_{d}_{turno}_{funcao}")
            m.add(demais >= reforco - 1)
            custo.append(PESO_REFORCO_CONCENTRADO * demais)

    inicio = cal[0]
    totais = []
    frente = a_frente(plano)
    for p in plano.pessoas:
        passado = plano.passado(p.id)

        def turnos_em(d: date, pid=p.id, antes=passado) -> dict[str, list]:
            if d < inicio:
                return {antes[d]: [1]} if d in antes else {}
            return no_turno[pid, d]

        def trab(d: date, pid=p.id, antes=passado):
            return int(d in antes) if d < inicio else trabalha[pid, d]

        # Descanso: entre dois turnos seguidos, e entre dois turnos com uma ou mais folgas no meio.
        for d in cal:
            for salto in range(1, r.folgas_por_semana + 2):
                antes = d - timedelta(days=salto)
                minimo = r.folga_min(salto - 1)
                folgas = sum(trab(d - timedelta(days=i)) for i in range(1, salto))
                for depois_id, depois in turnos_em(d).items():
                    curtos = [
                        v
                        for antes_id, vs in turnos_em(antes).items()
                        if salto * DIA + plano.turno[depois_id].comeca - plano.turno[antes_id].termina < minimo
                        for v in vs
                    ]
                    if curtos:
                        m.add(sum(curtos) + sum(depois) - folgas <= 1)

        janela = r.dias_seguidos_max + 1
        for d in cal:
            m.add(sum(trab(d - timedelta(days=i)) for i in range(janela)) <= r.dias_seguidos_max)

        domingos = [d for d in cal if d.weekday() == 6]
        for d in domingos:
            grupo = [trab(d - timedelta(days=7 * i)) for i in range(r.domingos_seguidos_max + 1)]
            m.add(sum(grupo) <= r.domingos_seguidos_max)
        if len(domingos) > 1:
            repetidos = m.new_int_var(0, len(domingos), f"domingos_{p.id}")
            m.add(repetidos >= sum(trab(d) for d in domingos) - 1)
            custo.append(PESO_DOMINGO_REPETIDO * repetidos)

        peso = {tipo: round(PESO_DO_HISTORICO[tipo] * de.get(p.id, 0)) for tipo, de in frente.items()}
        for d in plano.calendario:
            custo.append((peso["domingos"] * (d.weekday() == 6) + peso["feriados"] * (d in plano.feriados)) * trab(d))
            if peso["noites"]:
                noite = [v for t, vs in turnos_em(d).items() if plano.turno[t].da_noite for v in vs]
                custo.append(peso["noites"] * sum(noite))

        for s, inteira in enumerate(plano.semanas_civis):
            semana = [d for d in inteira if d >= inicio]
            # O que já foi trabalhado nesta semana conta, e mesmo acima do limite não trava o cálculo.
            antes_dela = {d: plano.trabalho(passado[d]) for d in inteira if d < inicio and d in passado}
            m.add(sum(trab(d) for d in semana) <= max(0, 7 - r.folgas_por_semana - len(antes_dela)))
            limite = min(p.carga_min, r.semanal(semana[-1]))
            ja_feito = sum(antes_dela.values())
            ja_por_dia = sum(max(0, minutos - r.diaria(d)) for d, minutos in antes_dela.items())
            feito = ja_feito + sum(plano.trabalho(t) * v for d in semana for t, vs in turnos_em(d).items() for v in vs)
            por_dia = ja_por_dia + sum(
                max(0, plano.trabalho(t) - r.diaria(d)) * v
                for d in semana
                for t, vs in turnos_em(d).items()
                for v in vs
            )
            # Hora extra da semana: o maior entre o que passou do limite semanal e a soma dos dias.
            teto = max(r.extra_semanal_max_min, ja_feito - limite, ja_por_dia)
            extra = m.new_int_var(0, teto, f"extra_{p.id}_{s}")
            m.add(extra >= feito - limite)
            m.add(extra >= por_dia)
            essencial.append(PESO_MINUTO_EXTRA * extra)
            if r.completar_carga:
                abaixo = m.new_int_var(0, limite, f"abaixo_{p.id}_{s}")
                m.add(abaixo >= limite - feito)
                custo.append(PESO_MINUTO_ABAIXO_DA_CARGA * abaixo)
            usados = {t for d in semana for t in turnos_em(d)}
            if len(usados) > 1:
                for t in usados:
                    usa = m.new_bool_var(f"usa_{p.id}_{s}_{t}")
                    for d in semana:
                        for v in turnos_em(d).get(t, []):
                            m.add_implication(v, usa)
                    custo.append(PESO_TROCA_DE_TURNO * usa)

        # Folga solta: um dia livre entre dois dias de trabalho. Duas folgas juntas descansam mais.
        for d in cal[:-1]:
            solta = m.new_bool_var(f"solta_{p.id}_{d}")
            m.add(solta >= trab(d - timedelta(days=1)) + trab(d + timedelta(days=1)) - trab(d) - 1)
            custo.append(PESO_FOLGA_SOLTA * solta)

        if not r.completar_carga and not any(p.impedimento(d) for d in plano.calendario):
            totais.append(sum(trab(d) for d in plano.calendario))

        for regra in plano.regras_da_equipe:
            if regra.tipo == "maximo_no_turno":
                for inteira in plano.semanas_civis:
                    ja = sum(passado.get(d) == regra.turno for d in inteira if d < inicio)
                    agora = sum(v for d in inteira if d >= inicio for v in turnos_em(d).get(regra.turno, []))
                    m.add(agora <= max(0, regra.vezes - ja))
            elif regra.tipo == "folga_depois":
                for d in cal:
                    ontem = turnos_em(d - timedelta(days=1)).get(regra.turno, [])
                    outros = [v for t, vs in turnos_em(d).items() if t != regra.turno for v in vs]
                    if ontem and outros:
                        m.add(sum(ontem) + sum(outros) <= 1)

    if len(totais) > 1:
        maior, menor = m.new_int_var(0, len(cal), "maior"), m.new_int_var(0, len(cal), "menor")
        for total in totais:
            m.add(maior >= total)
            m.add(menor <= total)
        custo.append(PESO_DIA_DESIGUAL * (maior - menor))

    for regra in plano.regras_da_equipe:
        if regra.tipo == "nao_juntos":
            a, b = regra.pessoas
            for d in cal:
                turnos_a, turnos_b = no_turno.get((a, d), {}), no_turno.get((b, d), {})
                for t in set(turnos_a) & set(turnos_b):
                    m.add(sum(turnos_a[t]) + sum(turnos_b[t]) <= 1)

    # Ajuste feito à mão é pedido forte, não ordem: se ele quebrar uma regra, a regra vence.
    for pessoa, dias in ajustes.items():
        for d, posto in dias.items():
            if (pessoa, d) not in trabalha:
                continue
            quer = trabalha[pessoa, d].negated() if posto is None else x.get((pessoa, d, posto.turno, posto.funcao))
            if quer is not None:
                essencial.append(PESO_AJUSTE_PERDIDO * (1 - quer))

    m.minimize(sum(essencial) + (sum(custo) if conforto else 0))
    return m, x, trabalha, faltas


def _sugerir(m: cp_model.CpModel, x, trabalha, partida: Atribuicoes) -> None:
    for (p, d, t, f), var in x.items():
        m.add_hint(var, partida.get(p, {}).get(d) == Posto(turno=t, funcao=f))
    for (p, d), var in trabalha.items():
        m.add_hint(var, d in partida.get(p, {}))


def _garantir(m: cp_model.CpModel) -> cp_model.CpSolver | None:
    """Fixa a partida, calcula o resto e devolve tudo ao modelo como sugestão completa.

    O solver já começa com uma solução na mão. Se o tempo acabar antes de ele achar outra melhor, é esta.
    """
    solver = cp_model.CpSolver()
    solver.parameters.fix_variables_to_their_hinted_value = True
    solver.parameters.max_time_in_seconds = 30
    solver.parameters.num_workers = 1
    if solver.solve(m) not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None
    m.clear_hints()
    for i in range(len(m.proto.variables)):
        var = m.get_int_var_from_proto_index(i)
        m.add_hint(var, solver.value(var))
    return solver


def _buscar(
    m: cp_model.CpModel,
    faltas: list,
    segundos: float,
    paciencia: float,
    semente: int,
    trabalhadores: int | None,
    avisar: Callable[[int], None],
    parar: threading.Event | None,
) -> tuple[cp_model.CpSolver | None, bool]:
    """O solver com a melhor solução, ou None, e se ela é comprovadamente a melhor possível."""
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(0.01, segundos)
    solver.parameters.random_seed = semente
    solver.parameters.num_workers = trabalhadores or min(8, os.cpu_count() or 1)
    acompanha = _Acompanha(faltas, avisar)
    fim = threading.Event()

    def vigiar() -> None:
        while not fim.wait(0.1):
            sem_melhora = acompanha.ultima is not None and time.monotonic() - acompanha.ultima > paciencia
            if sem_melhora or (parar and parar.is_set()):
                solver.stop_search()

    vigia = threading.Thread(target=vigiar, daemon=True)
    vigia.start()
    try:
        situacao = solver.solve(m, acompanha)
    finally:
        fim.set()
        vigia.join()
    achou = situacao in (cp_model.OPTIMAL, cp_model.FEASIBLE)
    return solver if achou else None, situacao == cp_model.OPTIMAL


def _ler(plano: Plano, solver: cp_model.CpSolver, x) -> Atribuicoes:
    atribuicoes: Atribuicoes = {p.id: {} for p in plano.pessoas}
    for (p, d, t, f), var in x.items():
        if solver.value(var):
            atribuicoes[p][d] = Posto(turno=t, funcao=f)
    return atribuicoes


def resolver(
    plano: Plano,
    segundos: float = 20,
    paciencia: float | None = None,
    semente: int = 7,
    trabalhadores: int | None = None,
    partida: Atribuicoes | None = None,
    ajustes: dict[str, dict[date, Posto | None]] | None = None,
    avisar: Callable[[Progresso], None] | None = None,
    parar: threading.Event | None = None,
) -> Resultado:
    """Procura a melhor escala. Para no tempo máximo, ou depois de `paciencia` segundos sem melhorar.

    `partida` é uma escala pronta que cobre o horizonte e respeita as regras: o resultado nunca é pior do que ela.
    Se ela tem vaga vazia, uma primeira busca cuida só de cobrir as vagas, e a segunda cuida do conforto.
    `parar` encerra a busca antes, com o melhor que houver.
    """
    comeco = time.monotonic()
    paciencia = paciencia or max(5, segundos / 8)

    def passou() -> float:
        return time.monotonic() - comeco

    def contar(faltas: int) -> None:
        if avisar:
            avisar(Progresso(passou(), faltas))

    def buscar(m: cp_model.CpModel, faltas: list, ate: float):
        return _buscar(m, faltas, ate - passou(), paciencia, semente, trabalhadores, contar, parar)

    if partida is not None:
        m, x, trabalha, faltas = _modelar(plano, ajustes or {}, conforto=False)
        _sugerir(m, x, trabalha, partida)
        garantia = _garantir(m)
        if garantia and any(garantia.value(v) for v in faltas):
            achado, _ = buscar(m, faltas, segundos * 0.6)
            if achado and achado.objective_value < garantia.objective_value:
                partida = _ler(plano, achado, x)

    m, x, trabalha, faltas = _modelar(plano, ajustes or {})
    garantia = None
    if partida is not None:
        _sugerir(m, x, trabalha, partida)
        garantia = _garantir(m)
    solver, otima = buscar(m, faltas, segundos)
    if garantia and not (solver and solver.objective_value <= garantia.objective_value):
        solver, otima = garantia, False
    if not solver:
        raise SemSolucao("O tempo acabou antes de achar uma escala. Aumente o tempo de cálculo.")
    return Resultado(plano.recortar(_ler(plano, solver, x)), otima, passou())
