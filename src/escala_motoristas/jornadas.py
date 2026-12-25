"""A jornada: o conjunto de viagens que UMA pessoa faz no mesmo dia, com o tempo de trabalho calculado."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from .modelos import Regras, Viagem


@dataclass(frozen=True)
class Jornada:
    viagens: tuple[Viagem, ...]
    inicio: int
    fim: int
    trabalho: int
    extra: int


def montar_jornada(viagens: Sequence[Viagem], regras: Regras) -> Jornada | None:
    """Devolve a jornada, ou None se uma pessoa não puder fazer estas viagens no mesmo dia."""
    ordem = sorted(viagens, key=lambda v: v.inicio)
    inicio = ordem[0].inicio - regras.preparo_antes_min
    fim = ordem[-1].fim + regras.encerramento_depois_min
    trabalho = fim - inicio
    for anterior, seguinte in zip(ordem, ordem[1:], strict=False):
        intervalo = seguinte.inicio - anterior.fim
        if intervalo < regras.troca_entre_viagens_min:
            return None
        if intervalo > regras.espera_paga_ate_min:
            if not regras.permite_dupla_pegada:
                return None
            trabalho -= intervalo
    if fim - inicio > regras.amplitude_max_min:
        return None
    extra = max(0, trabalho - regras.jornada_normal_min)
    if extra > regras.extra_diaria_max_min:
        return None
    return Jornada(tuple(ordem), inicio, fim, trabalho, extra)
