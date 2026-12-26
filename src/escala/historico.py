"""O que cada pessoa já trabalhou nos meses anteriores, para dividir domingos, noites e feriados por igual."""

from __future__ import annotations

from collections import defaultdict

from .modelos import Plano

# Diferença além disto não pesa mais: ninguém paga um ano inteiro num mês só.
MAIOR_DIFERENCA = {"domingos": 4.0, "noites": 8.0, "feriados": 2.0}
TIPOS = tuple(MAIOR_DIFERENCA)


def a_frente(plano: Plano) -> dict[str, dict[str, float]]:
    """tipo -> pessoa -> quantos já fez a mais do que o colega da mesma função que menos fez.

    A conta é pela parte que caberia a cada um: quem entrou há pouco ou ficou afastado não deve nada aos outros.
    """
    grupos = defaultdict(list)
    for p in plano.pessoas:
        if p.funcoes:
            grupos[p.funcoes[0]].append(p.id)
    saldo: dict[str, dict[str, float]] = {tipo: {} for tipo in TIPOS}
    for ids in grupos.values():
        for tipo, maior in MAIOR_DIFERENCA.items():
            contas = {i: getattr(plano.historico[i], tipo) for i in ids if i in plano.historico}
            podiam = sum(c.podia for c in contas.values())
            if not podiam:
                continue
            media = sum(c.fez for c in contas.values() if c.podia) / podiam
            deles = {i: max(-maior, min(maior, c.fez - media * c.podia)) for i, c in contas.items() if c.podia}
            menor = min(deles.values())
            # Quem acabou de entrar fica na média.
            saldo[tipo].update({i: deles.get(i, 0.0) - menor for i in ids})
    return saldo
