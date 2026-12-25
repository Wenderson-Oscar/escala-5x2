"""A referência de comparação: escalar como se faz na planilha, viagem por viagem, sem olhar adiante."""

from __future__ import annotations

from datetime import timedelta

from .jornadas import montar_jornada
from .modelos import Problema
from .solver import Escala


def escalar_em_ordem(problema: Problema) -> Escala:
    """Pega cada viagem na ordem do dia e entrega à primeira pessoa que pode. Respeita as mesmas regras."""
    regras = problema.regras
    atribuicoes = {}
    descobertas = []
    for dia in problema.calendario:
        semana = [dia - timedelta(days=i) for i in range(dia.weekday() + 1)]
        for viagem in problema.viagens_do_dia(dia):
            for motorista in problema.motoristas:
                chave = (motorista.id, dia)
                if motorista.impedimento(dia) or not motorista.conhece(viagem.linha):
                    continue
                atual = atribuicoes.get(chave)
                nova = montar_jornada([*(atual.viagens if atual else ()), viagem], regras)
                if nova is None or len(nova.viagens) > regras.viagens_por_jornada_max:
                    continue
                ontem = atribuicoes.get((motorista.id, dia - timedelta(days=1)))
                if ontem and 1440 + nova.inicio - ontem.fim < regras.descanso_entre_jornadas_min:
                    continue
                outras = [atribuicoes[motorista.id, d] for d in semana[1:] if (motorista.id, d) in atribuicoes]
                if len(outras) + 1 > 7 - regras.folgas_por_semana:
                    continue
                trabalho = sum(j.trabalho for j in outras) + nova.trabalho
                extra = max(trabalho - regras.jornada_semanal_min, sum(j.extra for j in outras) + nova.extra)
                if extra > regras.extra_semanal_max_min:
                    continue
                anteriores = [dia - timedelta(days=i) for i in range(1, regras.dias_seguidos_max + 1)]
                if all((motorista.id, d) in atribuicoes for d in anteriores):
                    continue
                atribuicoes[chave] = nova
                break
            else:
                descobertas.append(viagem)
    return Escala(atribuicoes, tuple(descobertas), "manual")
