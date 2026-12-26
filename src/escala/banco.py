"""O arquivo SQLite. Um processo só, uma conexão por pedido."""

from __future__ import annotations

import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

ESQUEMA = """
create table contas (
  id     text primary key,
  login  text not null unique collate nocase,
  nome   text not null,
  senha  text not null,
  papel  text not null check (papel in ('gestor', 'colaborador')),
  equipe text,  -- de quem é a escala que o colaborador vê
  pessoa text,
  criada text not null default current_timestamp
);
create table sessoes (
  chave text primary key,  -- o resumo da chave; a chave mesmo só o navegador tem
  conta text not null references contas on delete cascade,
  vence real not null
);
create table convites (
  chave  text primary key,
  papel  text not null check (papel in ('gestor', 'colaborador')),
  nome   text not null,
  equipe text,
  pessoa text,
  conta  text references contas on delete cascade,  -- preenchida quando é para trocar a senha
  vence  real not null
);
create table equipes (
  id     text primary key,
  versao integer not null,
  dados  text not null  -- pessoas, turnos, vagas e regras, em JSON
);
create table periodos (
  id        text primary key,
  equipe    text not null references equipes on delete cascade,
  inicio    text not null,
  publicado integer not null,
  versao    integer not null,
  dados     text not null  -- dias fechados, escala e trocas à mão, em JSON
);
create index periodos_da_equipe on periodos (equipe, inicio);
create table geral (versao integer not null);
insert into geral values (0);
pragma user_version = 1;
"""


def caminho() -> Path | None:
    """None é o modo de demonstração: sem contas, cada um com os planos no próprio navegador."""
    if os.environ.get("ESCALA_DEMONSTRACAO", "").strip() in ("1", "sim", "true"):
        return None
    return Path(os.environ.get("ESCALA_BANCO") or Path(__file__).parents[2] / "dados" / "escala.db")


@contextmanager
def abrir() -> Iterator[sqlite3.Connection]:
    """Uma transação: grava tudo no fim, ou nada se der erro."""
    arquivo = caminho()
    if arquivo is None:
        raise RuntimeError("O modo de demonstração não tem banco.")
    if not arquivo.exists():
        arquivo.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(arquivo, timeout=15, isolation_level=None)
    c.row_factory = sqlite3.Row
    try:
        c.execute("pragma foreign_keys = on")
        c.execute("pragma secure_delete = on")  # o que foi apagado some mesmo do arquivo
        if c.execute("pragma user_version").fetchone()[0] == 0:
            _criar(c, arquivo)
        c.execute("begin immediate")
        yield c
        c.execute("commit")
    except BaseException:
        if c.in_transaction:
            c.execute("rollback")
        raise
    finally:
        c.close()


def _criar(c: sqlite3.Connection, arquivo: Path) -> None:
    arquivo.chmod(0o600)
    try:
        c.executescript(f"begin exclusive;{ESQUEMA}commit;")
    except sqlite3.OperationalError:
        # Outro pedido criou primeiro.
        if c.in_transaction:
            c.execute("rollback")
        if c.execute("pragma user_version").fetchone()[0] == 0:
            raise


def copia() -> bytes:
    """O banco inteiro num arquivo, sem as entradas abertas nem os convites."""
    with abrir() as c:
        bruto = c.serialize()
    limpa = sqlite3.connect(":memory:")
    try:
        limpa.deserialize(bruto)
        limpa.executescript("delete from sessoes; delete from convites; vacuum;")
        return limpa.serialize()
    finally:
        limpa.close()
