"""Confere a escala pronta, regra por regra, sem usar nada do otimizador.

O otimizador pode ter um erro de modelagem. Este módulo recalcula tudo com data e hora de verdade, então
serve também para conferir uma escala mudada à mão.
"""

from __future__ import annotations

import math
from collections import Counter
from datetime import date, datetime, time, timedelta

from .modelos import DIAS_DA_SEMANA, Atribuicoes, Pessoa, Plano, Posto, duracao


def _violacao(regra: str, detalhe: str, pessoa: str | None = None, dia: date | None = None) -> dict:
    return {"regra": regra, "detalhe": detalhe, "pessoa": pessoa, "data": dia}


def _dia(d: date) -> str:
    return f"{DIAS_DA_SEMANA[d.weekday()]} {d:%d/%m}"


def _extra_da_semana(plano: Plano, pessoa: Pessoa, semana: dict[date, str], domingo: date) -> int:
    trabalho = {d: plano.trabalho(t) for d, t in semana.items()}
    limite = min(pessoa.carga_min, plano.regras.semanal(domingo))
    por_dia = sum(max(0, min_ - plano.regras.diaria(d)) for d, min_ in trabalho.items())
    return max(por_dia, sum(trabalho.values()) - limite, 0)


def _semanas(plano: Plano, turnos: dict[date, str]):
    for n, semana in enumerate(plano.semanas_civis, 1):
        yield n, semana, {d: turnos[d] for d in semana if d in turnos}


def auditar_pessoa(plano: Plano, p: Pessoa, postos: dict[date, Posto]) -> list[dict]:
    r = plano.regras
    erros = []

    def erro(regra: str, detalhe: str, dia: date | None = None) -> None:
        erros.append(_violacao(regra, detalhe, p.id, dia))

    validos = {d: posto for d, posto in postos.items() if posto.turno in plano.turno}
    for d, posto in sorted(validos.items()):
        turno = plano.turno[posto.turno]
        if d not in plano.calendario:
            erro("Período", f"{_dia(d)} está fora do período", d)
        if motivo := p.impedimento(d):
            erro("Disponibilidade", f"{_dia(d)}: {motivo}", d)
        if posto.funcao not in p.funcoes:
            erro("Função", f"{_dia(d)}: não faz a função {posto.funcao}", d)
        if p.turnos is not None and turno.id not in p.turnos:
            erro("Turno", f"{_dia(d)}: não trabalha no turno {turno.nome}", d)
        trabalho, limite = plano.trabalho(turno.id), r.diaria(d) + r.extra_diaria_max_min
        if trabalho > limite:
            erro("Jornada do dia", f"{_dia(d)}: {duracao(trabalho)}, e o limite é {duracao(limite)}", d)

    turnos = {**plano.passado(p.id), **{d: posto.turno for d, posto in validos.items()}}
    dias = sorted(turnos)
    for antes, depois in zip(dias, dias[1:], strict=False):
        if depois < plano.comeco:
            continue
        a, b = plano.turno[turnos[antes]], plano.turno[turnos[depois]]
        saida = datetime.combine(antes, time()) + timedelta(minutes=a.termina)
        entrada = datetime.combine(depois, time()) + timedelta(minutes=b.comeca)
        pausa = int((entrada - saida).total_seconds() // 60)
        folgas = (depois - antes).days - 1
        minimo = r.descanso_entre_jornadas_min + 24 * 60 * min(folgas, r.folgas_por_semana)
        if pausa < minimo:
            o_que = {0: "Descanso entre jornadas", 1: "Folga curta"}.get(folgas, "Folgas curtas")
            erro(
                o_que, f"{_dia(depois)}: {duracao(pausa)} desde o último turno, e o mínimo é {duracao(minimo)}", depois
            )

    seguidos, ontem = 0, None
    for d in dias:
        seguidos = seguidos + 1 if ontem and (d - ontem).days == 1 else 1
        ontem = d
        if seguidos > r.dias_seguidos_max and d >= plano.comeco:
            erro("Dias seguidos", f"{_dia(d)}: {seguidos}º dia sem folga", d)

    seguidos, ontem = 0, None
    for d in (d for d in dias if d.weekday() == 6):
        seguidos = seguidos + 1 if ontem and (d - ontem).days == 7 else 1
        ontem = d
        if seguidos > r.domingos_seguidos_max and d >= plano.comeco:
            erro("Domingos", f"{_dia(d)}: {seguidos}º domingo seguido", d)

    for n, semana, feitos in _semanas(plano, turnos):
        antes = {d: t for d, t in feitos.items() if d < plano.comeco}
        if len(antes) == len(feitos):
            continue  # nada desta semana foi escalado neste período
        folgas = 7 - len(feitos)
        if folgas < r.folgas_por_semana:
            erro("Folgas da semana", f"semana {n}: {folgas} em vez de {r.folgas_por_semana}", max(feitos))
        extra = _extra_da_semana(plano, p, feitos, semana[-1])
        if extra > max(r.extra_semanal_max_min, _extra_da_semana(plano, p, antes, semana[-1])):
            erro("Hora extra da semana", f"semana {n}: {duracao(extra)}", max(feitos))
        for regra in plano.regras_da_equipe:
            if regra.tipo == "maximo_no_turno" and regra.turno in plano.turno:
                vezes = [d for d, t in feitos.items() if t == regra.turno]
                if len(vezes) > regra.vezes:
                    nome = plano.turno[regra.turno].nome
                    erro("Regra da equipe", f"semana {n}: {len(vezes)} vezes no turno {nome}", max(vezes))

    for regra in plano.regras_da_equipe:
        if regra.tipo == "folga_depois":
            for d in dias:
                amanha = turnos.get(d + timedelta(days=1))
                if turnos[d] == regra.turno and amanha not in (None, regra.turno) and d >= plano.comeco - timedelta(1):
                    nome = plano.turno[regra.turno].nome
                    erro(
                        "Regra da equipe",
                        f"{_dia(d + timedelta(1))}: mudou de turno depois do {nome}",
                        d + timedelta(1),
                    )
    return erros


def _pares_juntos(plano: Plano, escala: Atribuicoes) -> list[dict]:
    nomes = {p.id: p.nome for p in plano.pessoas}
    erros = []
    for regra in plano.regras_da_equipe:
        if regra.tipo != "nao_juntos" or not set(regra.pessoas) <= set(nomes):
            continue
        a, b = regra.pessoas
        for d, posto in sorted(escala.get(a, {}).items()):
            outro = escala.get(b, {}).get(d)
            if outro and outro.turno == posto.turno:
                erros.append(_violacao("Regra da equipe", f"{_dia(d)}: no mesmo turno que {nomes[b]}", a, d))
    return erros


def problemas_do_turno(plano: Plano) -> list[dict]:
    """Intervalo de refeição menor do que o do art. 71 da CLT. É defeito do turno, não de quem está nele."""
    erros = []
    for t in plano.turnos:
        relogio = t.termina - t.comeca - t.intervalo
        minimo = 60 if relogio > 360 else 15 if relogio > 240 else 0
        if t.intervalo < minimo:
            erros.append(
                _violacao("Intervalo", f"{t.nome}: {t.intervalo} min, e a CLT (art. 71) pede pelo menos {minimo} min")
            )
    return erros


def conferir(plano: Plano, escala: Atribuicoes) -> dict:
    """Violações, postos vazios e os números de cada pessoa."""
    pessoas = {p.id: p for p in plano.pessoas}
    cal = plano.calendario
    escala = {pid: postos for pid, postos in escala.items() if pid in pessoas}

    violacoes = problemas_do_turno(plano)
    por_pessoa = {}
    for p in plano.pessoas:
        postos = {d: posto for d, posto in escala.get(p.id, {}).items() if posto.turno in plano.turno}
        violacoes += auditar_pessoa(plano, p, postos)
        turnos = {d: posto.turno for d, posto in postos.items()}
        passado = plano.passado(p.id)
        semanas = []
        for _, semana, feitos in _semanas(plano, turnos):
            # A hora extra de uma semana cortada pela virada: só a parte que este período acrescentou.
            antes = {d: passado[d] for d in semana if d in passado}
            extra = _extra_da_semana(plano, p, {**antes, **feitos}, semana[-1])
            inteira = semana[0] >= plano.comeco and semana[-1] <= cal[-1]
            semanas.append(
                {
                    "trabalho": sum(plano.trabalho(t) for t in feitos.values()),
                    "extra": extra - _extra_da_semana(plano, p, antes, semana[-1]),
                    "limite": min(p.carga_min, plano.regras.semanal(semana[-1])) if inteira else None,
                    "dias": len(feitos),
                }
            )
        por_pessoa[p.id] = {
            "trabalho": sum(s["trabalho"] for s in semanas),
            "extra": sum(s["extra"] for s in semanas),
            "dias": len(turnos),
            "folgas": sum(1 for d in cal if d not in turnos and not p.ausente(d)),
            "domingos": sum(1 for d in turnos if d.weekday() == 6),
            "feriados": sum(1 for d in turnos if d in plano.feriados),
            "noites": sum(1 for t in turnos.values() if plano.turno[t].da_noite),
            "semanas": semanas,
        }
    violacoes += _pares_juntos(plano, escala)

    presentes = Counter((d, posto.turno, posto.funcao) for postos in escala.values() for d, posto in postos.items())
    faltas, total, reforcos = [], 0, 0
    for d in cal:
        for (turno, funcao), pede in plano.pedidos(d).items():
            tem = presentes[d, turno, funcao]
            total += pede
            reforcos += max(0, tem - pede)
            if tem < pede:
                faltas.append({"data": d, "turno": turno, "funcao": funcao, "faltam": pede - tem})
    return {
        "violacoes": violacoes,
        "faltas": faltas,
        "pessoas": por_pessoa,
        "resumo": {
            "postos": total,
            "vazios": sum(f["faltam"] for f in faltas),
            "reforcos": reforcos,
            "extra": sum(p["extra"] for p in por_pessoa.values()),
            "escalados": sum(1 for p in por_pessoa.values() if p["dias"]),
        },
    }


def problemas_se(plano: Plano, escala: Atribuicoes, p: Pessoa, dia: date, posto: Posto | None) -> list[str]:
    """O que esta troca quebraria e que hoje não está quebrado."""
    antes = escala.get(p.id, {})
    depois = {d: x for d, x in antes.items() if d != dia}
    if posto:
        depois[dia] = posto

    def problemas(postos: dict[date, Posto]) -> set[tuple[str, str]]:
        achados = auditar_pessoa(plano, p, postos) + _pares_juntos(plano, {**escala, p.id: postos})
        return {(e["regra"], e["detalhe"]) for e in achados}

    return [f"{regra}: {detalhe}" for regra, detalhe in sorted(problemas(depois) - problemas(antes))]


def diagnosticar(plano: Plano) -> dict:
    """O que dá para avisar antes de calcular: turno fora da lei, função sem gente, equipe pequena demais."""
    r = plano.regras
    avisos = []

    def aviso(grave: bool, onde: str, texto: str, alvo: str | None = None) -> None:
        avisos.append({"grave": grave, "onde": onde, "texto": texto, "alvo": alvo})

    for v in problemas_do_turno(plano):
        aviso(True, "turnos", v["detalhe"] + ".")
    diario = r.diaria(plano.comeco)
    turnos = {}
    for t in plano.turnos:
        trabalho = plano.trabalho(t.id)
        turnos[t.id] = {"trabalho": trabalho, "noturno": t.noturno(), "extra": max(0, trabalho - diario)}
        if trabalho > diario + r.extra_diaria_max_min:
            limite = duracao(diario + r.extra_diaria_max_min)
            aviso(
                True,
                "turnos",
                f"{t.nome} tem {duracao(trabalho)} de trabalho. O limite por dia é {limite}, então ele não entra na escala.",
                t.id,
            )
        elif trabalho > diario:
            aviso(
                False,
                "turnos",
                f"{t.nome} passa {duracao(trabalho - diario)} da jornada normal e gera hora extra todo dia.",
                t.id,
            )

    capacidade = {}
    semana = plano.calendario[:7]
    funcoes = list(dict.fromkeys([*plano.funcoes, *plano.necessidade, *(f for p in plano.pessoas for f in p.funcoes)]))
    for funcao in funcoes:
        equipe = [p for p in plano.pessoas if funcao in p.funcoes]
        por_dia = [sum(n for (_, f), n in plano.pedidos(d).items() if f == funcao) for d in semana]
        postos = sum(por_dia)
        # Conta de mínimo: ninguém cobre mais postos do que os dias de trabalho da semana.
        minimo = max(math.ceil(postos / (7 - r.folgas_por_semana)), max(por_dia, default=0))
        capacidade[funcao] = {"postos": postos, "minimo": minimo, "tem": len(equipe)}
        if postos and not equipe:
            aviso(True, "pessoas", f"Ninguém faz a função {funcao}, e ela é pedida {postos} vezes por semana.")
        elif minimo > len(equipe):
            aviso(
                True,
                "pessoas",
                f"{funcao}: são {postos} postos por semana, e isso pede pelo menos {minimo} pessoas. A equipe tem {len(equipe)}.",
            )
        elif equipe and not postos:
            aviso(False, "turnos", f"Nenhum turno pede a função {funcao}.")

    fim = plano.calendario[-1]
    for p in plano.pessoas:
        if p.validade_documento and p.validade_documento < fim:
            quando = f"{p.validade_documento:%d/%m/%Y}"
            aviso(False, "pessoas", f"O documento de {p.nome} vence em {quando}. Depois disso, sai da escala.", p.id)
        if p.turnos is not None and not set(p.turnos) & set(plano.turno):
            aviso(True, "pessoas", f"{p.nome} não tem nenhum turno marcado e não entra na escala.", p.id)
        teto = r.semanal(semana[-1])
        if p.carga_min > teto:
            aviso(
                False,
                "pessoas",
                f"A carga de {p.nome} é de {p.carga_semanal:g} h, acima do limite de {duracao(teto)}. Vale o limite.",
                p.id,
            )
    return {"avisos": avisos, "turnos": turnos, "capacidade": capacidade}
