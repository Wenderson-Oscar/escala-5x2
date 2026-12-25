"""O vocabulário do problema. Horários são minutos desde a meia-noite do dia em que a viagem começa."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path


class ErroDeEntrada(ValueError):
    """O arquivo de entrada tem um problema que a pessoa consegue corrigir."""


def para_minutos(hora: str) -> int:
    try:
        h, m = (int(p) for p in hora.split(":"))
    except ValueError as erro:
        raise ErroDeEntrada(f"Horário inválido: {hora!r}. Use HH:MM.") from erro
    if not (0 <= h < 24 and 0 <= m < 60):
        raise ErroDeEntrada(f"Horário inválido: {hora!r}. Use HH:MM entre 00:00 e 23:59.")
    return h * 60 + m


def para_hora(minutos: int) -> str:
    return f"{minutos // 60 % 24:02d}:{minutos % 60:02d}"


def duracao(minutos: int) -> str:
    return f"{minutos // 60}h{minutos % 60:02d}"


@dataclass(frozen=True)
class Regras:
    """Limites da jornada. Tudo é parâmetro: a lei muda e cada convenção coletiva tem o seu número."""

    jornada_normal_min: int = 8 * 60
    extra_diaria_max_min: int = 2 * 60
    jornada_semanal_min: int = 42 * 60
    extra_semanal_max_min: int = 6 * 60
    descanso_entre_jornadas_min: int = 11 * 60
    folgas_por_semana: int = 2
    dias_seguidos_max: int = 6
    # Intervalo entre viagens até este limite é tempo à disposição e conta como jornada.
    espera_paga_ate_min: int = 2 * 60
    # Intervalo maior (dupla pegada) não conta, mas exige acordo. False proíbe.
    permite_dupla_pegada: bool = True
    amplitude_max_min: int = 13 * 60
    preparo_antes_min: int = 15
    encerramento_depois_min: int = 10
    troca_entre_viagens_min: int = 10
    viagens_por_jornada_max: int = 4


@dataclass(frozen=True)
class Motorista:
    id: str
    nome: str
    linhas: frozenset[str] | None = None
    ausencias: frozenset[date] = frozenset()
    # Documento -> validade. Vencido, o motorista não é escalado a partir do dia seguinte.
    documentos: dict[str, date] = field(default_factory=dict, hash=False)

    def impedimento(self, dia: date) -> str | None:
        if dia in self.ausencias:
            return "ausência registrada"
        for documento, validade in self.documentos.items():
            if dia > validade:
                return f"{documento} vencido em {validade:%d/%m/%Y}"
        return None

    def conhece(self, linha: str) -> bool:
        return self.linhas is None or linha in self.linhas


@dataclass(frozen=True)
class Viagem:
    id: str
    linha: str
    dia: date
    inicio: int
    fim: int  # passa de 1440 quando a viagem vira a noite

    @property
    def horario(self) -> str:
        return f"{para_hora(self.inicio)}–{para_hora(self.fim)}"


@dataclass(frozen=True)
class Problema:
    inicio: date
    dias: int
    motoristas: tuple[Motorista, ...]
    viagens: tuple[Viagem, ...]
    regras: Regras = Regras()

    @property
    def calendario(self) -> list[date]:
        return [self.inicio + timedelta(days=i) for i in range(self.dias)]

    def viagens_do_dia(self, dia: date) -> list[Viagem]:
        return sorted((v for v in self.viagens if v.dia == dia), key=lambda v: (v.inicio, v.id))


DIAS_DA_SEMANA = ("seg", "ter", "qua", "qui", "sex", "sab", "dom")


def carregar(caminho: Path) -> Problema:
    """Lê o JSON de entrada, abre a grade semanal em viagens datadas e valida."""
    try:
        bruto = json.loads(caminho.read_text(encoding="utf-8"))
    except json.JSONDecodeError as erro:
        raise ErroDeEntrada(f"{caminho.name} não é um JSON válido: {erro}") from erro

    try:
        inicio = date.fromisoformat(bruto["inicio"])
        dias = int(bruto["dias"])
        regras = Regras(**bruto.get("regras", {}))
        motoristas = tuple(
            Motorista(
                id=m["id"],
                nome=m["nome"],
                linhas=frozenset(m["linhas"]) if "linhas" in m else None,
                ausencias=frozenset(date.fromisoformat(d) for d in m.get("ausencias", [])),
                documentos={k: date.fromisoformat(v) for k, v in m.get("documentos", {}).items()},
            )
            for m in bruto["motoristas"]
        )
        grade = bruto["grade"]
    except (KeyError, TypeError) as erro:
        raise ErroDeEntrada(f"Campo ausente ou desconhecido na entrada: {erro}") from erro

    if inicio.weekday() != 0 or dias % 7 or dias <= 0:
        raise ErroDeEntrada("O período precisa começar numa segunda-feira e ter semanas completas (7, 14, 21...).")
    if len({m.id for m in motoristas}) != len(motoristas):
        raise ErroDeEntrada("Há motoristas com o mesmo id.")

    viagens = []
    for item in grade:
        desconhecidos = set(item["dias"]) - set(DIAS_DA_SEMANA)
        if desconhecidos:
            raise ErroDeEntrada(f"Dia da semana desconhecido em {item['id']}: {sorted(desconhecidos)}")
        saida, chegada = para_minutos(item["inicio"]), para_minutos(item["fim"])
        if chegada <= saida:
            chegada += 1440
        for i in range(dias):
            dia = inicio + timedelta(days=i)
            if DIAS_DA_SEMANA[dia.weekday()] in item["dias"]:
                viagens.append(Viagem(f"{item['id']}@{dia.isoformat()}", item["linha"], dia, saida, chegada))
    if len({v.id for v in viagens}) != len(viagens):
        raise ErroDeEntrada("Há viagens com o mesmo id na grade.")
    return Problema(inicio, dias, motoristas, tuple(viagens), regras)
