from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .auditoria import auditar, resumir
from .modelos import ErroDeEntrada, carregar, duracao
from .planilha import escalar_em_ordem
from .relatorio import gerar_html, gravar_csv
from .solver import resolver


def main() -> int:
    p = argparse.ArgumentParser(description="Gera a escala de motoristas a partir de um JSON.")
    p.add_argument("entrada", type=Path)
    p.add_argument("--saida", type=Path, default=Path("saida"))
    p.add_argument("--segundos", type=float, default=30, help="tempo máximo de cálculo")
    args = p.parse_args()
    try:
        problema = carregar(args.entrada)
    except (ErroDeEntrada, OSError) as erro:
        print(f"Erro: {erro}", file=sys.stderr)
        return 2

    em_ordem = escalar_em_ordem(problema)
    escala = resolver(problema, segundos=args.segundos, partida=em_ordem)
    violacoes = auditar(problema, escala)
    resumo = resumir(problema, escala)
    manual = resumir(problema, em_ordem)
    args.saida.mkdir(parents=True, exist_ok=True)
    (args.saida / "escala.html").write_text(gerar_html(problema, escala, resumo, violacoes, manual), encoding="utf-8")
    gravar_csv(problema, escala, args.saida / "escala.csv")

    print(f"Solução {escala.situacao}")
    print(f"Viagens sem motorista: {resumo.descobertas} de {resumo.viagens} (em ordem: {manual.descobertas})")
    print(f"Hora extra: {duracao(resumo.extra_min)} (em ordem: {duracao(manual.extra_min)})")
    print(f"Jornadas abertas: {resumo.jornadas} (em ordem: {manual.jornadas})")
    print(f"Violações encontradas pela auditoria: {len(violacoes)}")
    print(f"Relatório em {args.saida / 'escala.html'}")
    return 1 if violacoes else 0


if __name__ == "__main__":
    raise SystemExit(main())
