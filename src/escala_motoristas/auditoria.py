"""Confere a escala pronta, regra por regra, sem usar nada do solver.

O solver pode ter um erro de modelagem. Este módulo recalcula tudo a partir dos horários das viagens,
então serve também para auditar uma escala feita à mão.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import timedelta

from .modelos import Problema, duracao
from .solver import Escala


@dataclass(frozen=True)
class Violacao:
    regra: str
    quem: str
    detalhe: str


def tempo_de_trabalho(viagens, regras) -> int:
    ordem = sorted(viagens, key=lambda v: v.inicio)
    total = regras.preparo_antes_min + regras.encerramento_depois_min + sum(v.fim - v.inicio for v in ordem)
    for a, b in zip(ordem, ordem[1:], strict=False):
        espera = b.inicio - a.fim
        if espera <= regras.espera_paga_ate_min:
            total += espera
    return total


def extra_da_semana(minutos_por_dia: list[int], regras) -> int:
    por_dia = sum(max(0, t - regras.jornada_normal_min) for t in minutos_por_dia)
    return max(por_dia, sum(minutos_por_dia) - regras.jornada_semanal_min, 0)


def auditar(problema: Problema, escala: Escala) -> list[Violacao]:
    regras = problema.regras
    erros: list[Violacao] = []

    vezes = Counter(v.id for j in escala.atribuicoes.values() for v in j.viagens)
    vezes.update(v.id for v in escala.descobertas)
    for viagem in problema.viagens:
        if vezes[viagem.id] != 1:
            erros.append(Violacao("cobertura", viagem.id, f"aparece {vezes[viagem.id]} vezes"))

    for motorista in problema.motoristas:
        dias = {}
        for dia in problema.calendario:
            jornada = escala.atribuicoes.get((motorista.id, dia))
            if jornada is None:
                continue
            viagens = sorted(jornada.viagens, key=lambda v: v.inicio)
            comeco = viagens[0].inicio - regras.preparo_antes_min
            termino = viagens[-1].fim + regras.encerramento_depois_min
            trabalho = tempo_de_trabalho(viagens, regras)
            dias[dia] = (comeco, termino, trabalho)
            quando = f"{dia:%d/%m}"

            motivo = motorista.impedimento(dia)
            if motivo:
                erros.append(Violacao("disponibilidade", motorista.nome, f"{quando}: {motivo}"))
            for v in viagens:
                if v.dia != dia or not motorista.conhece(v.linha):
                    erros.append(Violacao("habilitação", motorista.nome, f"{quando}: não pode fazer {v.id}"))
            for a, b in zip(viagens, viagens[1:], strict=False):
                espera = b.inicio - a.fim
                if espera < regras.troca_entre_viagens_min:
                    erros.append(Violacao("sobreposição", motorista.nome, f"{quando}: {a.id} e {b.id}"))
                if espera > regras.espera_paga_ate_min and not regras.permite_dupla_pegada:
                    erros.append(Violacao("dupla pegada", motorista.nome, f"{quando}: intervalo de {duracao(espera)}"))
            if trabalho > regras.jornada_normal_min + regras.extra_diaria_max_min:
                erros.append(Violacao("jornada diária", motorista.nome, f"{quando}: {duracao(trabalho)}"))
            if termino - comeco > regras.amplitude_max_min:
                erros.append(Violacao("amplitude", motorista.nome, f"{quando}: {duracao(termino - comeco)}"))

        for dia, (_, termino, _) in dias.items():
            seguinte = dias.get(dia + timedelta(days=1))
            if seguinte:
                descanso = 1440 + seguinte[0] - termino
                if descanso < regras.descanso_entre_jornadas_min:
                    erros.append(Violacao("descanso", motorista.nome, f"após {dia:%d/%m}: {duracao(descanso)}"))

        calendario = problema.calendario
        for i in range(0, len(calendario), 7):
            semana = [d for d in calendario[i : i + 7] if d in dias]
            if 7 - len(semana) < regras.folgas_por_semana:
                erros.append(Violacao("folgas", motorista.nome, f"semana {i // 7 + 1}: {7 - len(semana)} folga(s)"))
            extra = extra_da_semana([dias[d][2] for d in semana], regras)
            if extra > regras.extra_semanal_max_min:
                erros.append(Violacao("extra semanal", motorista.nome, f"semana {i // 7 + 1}: {duracao(extra)}"))

        seguidos = 0
        for dia in calendario:
            seguidos = seguidos + 1 if dia in dias else 0
            if seguidos == regras.dias_seguidos_max + 1:
                erros.append(Violacao("dias seguidos", motorista.nome, f"até {dia:%d/%m}: {seguidos} dias"))
    return erros


@dataclass(frozen=True)
class Resumo:
    viagens: int
    descobertas: int
    motoristas_usados: int
    jornadas: int
    extra_min: int
    horas_por_motorista: dict[str, int]


def resumir(problema: Problema, escala: Escala) -> Resumo:
    regras = problema.regras
    horas, extra = {}, 0
    for motorista in problema.motoristas:
        total = 0
        for i in range(0, problema.dias, 7):
            semana = [
                tempo_de_trabalho(escala.atribuicoes[motorista.id, d].viagens, regras)
                for d in problema.calendario[i : i + 7]
                if (motorista.id, d) in escala.atribuicoes
            ]
            total += sum(semana)
            extra += extra_da_semana(semana, regras)
        horas[motorista.id] = total
    return Resumo(
        viagens=len(problema.viagens),
        descobertas=len(escala.descobertas),
        motoristas_usados=sum(1 for h in horas.values() if h),
        jornadas=len(escala.atribuicoes),
        extra_min=extra,
        horas_por_motorista=horas,
    )
