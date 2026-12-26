"""O plano: pessoas, turnos, quantas pessoas cada turno pede e as regras. É o mesmo JSON que o navegador guarda."""

from __future__ import annotations

from calendar import monthrange
from datetime import date, timedelta
from functools import cached_property
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import lei

DIAS_DA_SEMANA = ("seg", "ter", "qua", "qui", "sex", "sab", "dom")
DiaDaSemana = Literal["seg", "ter", "qua", "qui", "sex", "sab", "dom"]
Id = Annotated[str, Field(min_length=1, max_length=40)]
Nome = Annotated[str, Field(min_length=1, max_length=80)]
Hora = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
DIA = 1440


def para_minutos(hora: str) -> int:
    h, m = hora.split(":")
    return int(h) * 60 + int(m)


def duracao(minutos: int) -> str:
    return f"{minutos // 60}h{minutos % 60:02d}"


class Base(BaseModel):
    model_config = ConfigDict(extra="ignore")


class Turno(Base):
    id: Id
    nome: Nome
    inicio: Hora
    fim: Hora
    intervalo: int = Field(default=60, ge=0, le=300)  # minutos, fora da jornada

    @property
    def da_noite(self) -> bool:
        """Conta como noite para a pessoa: duas horas ou mais entre 22h e 5h."""
        return self.noturno() >= 120

    @cached_property
    def comeca(self) -> int:
        return para_minutos(self.inicio)

    @cached_property
    def termina(self) -> int:
        """Passa de 1440 quando o turno vira a noite."""
        fim = para_minutos(self.fim)
        return fim if fim > self.comeca else fim + DIA

    @model_validator(mode="after")
    def _intervalo_cabe(self):
        if self.intervalo >= self.termina - self.comeca:
            raise ValueError(f"O intervalo do turno {self.nome} é maior do que o próprio turno.")
        return self

    def trechos(self) -> list[tuple[int, int]]:
        """Os períodos trabalhados, com o intervalo no meio do turno."""
        meio = (self.comeca + self.termina - self.intervalo) // 2
        return [(self.comeca, meio), (meio + self.intervalo, self.termina)]

    def noturno(self) -> int:
        """Minutos de relógio que valem como noite: das 22h às 5h, e o que passa das 5h num turno que é da noite.

        A CLT (art. 73, § 5º) estende a regra à prorrogação. Aqui, "da noite" é ter metade ou mais do trabalho nela.
        """

        def entre(faixas: list[tuple[int, int]]) -> int:
            return sum(max(0, min(b, f) - max(a, i)) for a, b in self.trechos() for i, f in faixas)

        noite = entre([(0, 300), (1320, 1740), (2760, 3180)])
        if 2 * noite < self.termina - self.comeca - self.intervalo:
            return noite
        return noite + entre([(300, self.termina)] if self.comeca < 300 else [(1740, self.termina)])

    def trabalho(self, noturna_reduzida: bool) -> int:
        relogio = self.termina - self.comeca - self.intervalo
        # 60 / 52,5 = 8 / 7: cada minuto noturno vale 1/7 a mais.
        return relogio + round(self.noturno() / 7) if noturna_reduzida else relogio


class Ausencia(Base):
    de: date
    ate: date
    motivo: str = Field(default="", max_length=80)

    @model_validator(mode="after")
    def _ordem(self):
        if self.ate < self.de:
            raise ValueError("A ausência termina antes de começar.")
        return self


class Pessoa(Base):
    id: Id
    nome: Nome
    funcoes: list[Nome] = Field(min_length=1, max_length=10)
    carga_semanal: float = Field(default=42, gt=0, le=60)  # horas do contrato
    turnos: list[Id] | None = None  # None = qualquer turno
    dias_indisponiveis: list[DiaDaSemana] = []
    ausencias: list[Ausencia] = Field(default=[], max_length=60)
    # CNH, certificado, habilitação técnica: vencido, a pessoa sai da escala a partir do dia seguinte.
    validade_documento: date | None = None

    @property
    def carga_min(self) -> int:
        return round(self.carga_semanal * 60)

    def ausente(self, dia: date) -> str | None:
        """Férias, curso, documento vencido: o dia não é trabalho nem folga."""
        for a in self.ausencias:
            if a.de <= dia <= a.ate:
                return a.motivo or "ausência"
        if self.validade_documento and dia > self.validade_documento:
            return f"documento vencido em {self.validade_documento:%d/%m/%Y}"
        return None

    def impedimento(self, dia: date) -> str | None:
        if motivo := self.ausente(dia):
            return motivo
        if DIAS_DA_SEMANA[dia.weekday()] in self.dias_indisponiveis:
            return "dia indisponível"
        return None


class Regras(Base):
    # None = seguir a lei pela data da semana.
    jornada_semanal_min: int | None = Field(default=None, ge=60, le=3600)
    jornada_diaria_min: int | None = Field(default=None, ge=60, le=720)
    extra_diaria_max_min: int = Field(default=120, ge=0, le=300)
    extra_semanal_max_min: int = Field(default=240, ge=0, le=1200)
    descanso_entre_jornadas_min: int = Field(default=660, ge=0, le=1440)
    folgas_por_semana: int = Field(default=2, ge=1, le=5)
    dias_seguidos_max: int = Field(default=6, ge=1, le=12)
    domingos_seguidos_max: int = Field(default=2, ge=0, le=6)
    hora_noturna_reduzida: bool = True
    completar_carga: bool = True

    def semanal(self, domingo: date) -> int:
        """O limite da semana que termina neste domingo. Na semana da virada vale o menor."""
        return self.jornada_semanal_min or lei.teto_semanal_min(domingo)

    def diaria(self, dia: date) -> int:
        return self.jornada_diaria_min or lei.teto_diario_min(dia)

    def folga_min(self, dias_de_folga: int) -> int:
        """Tempo mínimo entre dois turnos separados por N dias de folga: 11 h mais 24 h por folga."""
        return self.descanso_entre_jornadas_min + DIA * min(dias_de_folga, self.folgas_por_semana)


class NaoJuntos(Base):
    tipo: Literal["nao_juntos"]
    id: Id
    pessoas: list[Id] = Field(min_length=2, max_length=2)


class MaximoNoTurno(Base):
    tipo: Literal["maximo_no_turno"]
    id: Id
    turno: Id
    vezes: int = Field(ge=0, le=7)


class FolgaDepois(Base):
    tipo: Literal["folga_depois"]
    id: Id
    turno: Id


RegraDaEquipe = Annotated[NaoJuntos | MaximoNoTurno | FolgaDepois, Field(discriminator="tipo")]


class Posto(Base):
    """Onde a pessoa está num dia: o turno e a função que ela faz nele."""

    turno: Id
    funcao: Nome


class Conta(Base):
    """Quantos a pessoa fez, e em quantos dias desses ela podia ter sido escalada."""

    fez: int = Field(default=0, ge=0)
    podia: int = Field(default=0, ge=0)


class Historico(Base):
    domingos: Conta = Conta()
    noites: Conta = Conta()
    feriados: Conta = Conta()


# pessoa -> dia -> posto
Atribuicoes = dict[str, dict[date, Posto]]


class Plano(Base):
    nome: str = Field(default="Escala", max_length=120)
    inicio: date
    semanas: int = Field(default=1, ge=1, le=6)
    # O mês do calendário, do dia 1 ao último. Aqui `semanas` não conta.
    mensal: bool = False
    funcoes: list[Nome] = Field(default=[], max_length=30)
    turnos: list[Turno] = Field(default=[], max_length=12)
    pessoas: list[Pessoa] = Field(default=[], max_length=500)
    # função -> turno -> pessoas pedidas de segunda a domingo
    necessidade: dict[str, dict[str, list[Annotated[int, Field(ge=0, le=500)]]]] = {}
    dias_fechados: list[date] = Field(default=[], max_length=60)
    regras: Regras = Regras()
    regras_da_equipe: list[RegraDaEquipe] = Field(default=[], max_length=60)
    # Os últimos dias do período anterior, para o descanso e os domingos valerem também na virada.
    anterior: dict[str, dict[date, Id]] = {}
    # Num período já começado, o primeiro dia que ainda pode mudar. Os de antes dele vêm em `anterior`.
    desde: date | None = None
    feriados: list[date] = Field(default=[], max_length=60)
    # O que cada pessoa fez nos doze meses antes deste período. Só pesa na divisão, não nas regras.
    historico: dict[str, Historico] = {}

    @model_validator(mode="after")
    def _consistente(self):
        if self.mensal and self.inicio.day != 1:
            raise ValueError("O mês precisa começar no dia 1.")
        if not self.mensal and self.inicio.weekday() != 0:
            raise ValueError("O período precisa começar numa segunda-feira.")
        if self.desde and (self.desde < self.inicio or not self.calendario):
            raise ValueError("O dia em que o cálculo começa fica fora do período.")
        for rotulo, itens in (("pessoas", self.pessoas), ("turnos", self.turnos)):
            if len({i.id for i in itens}) != len(itens):
                raise ValueError(f"Há {rotulo} com o mesmo código.")
        for por_turno in self.necessidade.values():
            if any(len(semana) != 7 for semana in por_turno.values()):
                raise ValueError("A necessidade de cada turno precisa ter sete dias.")
        return self

    @property
    def comeco(self) -> date:
        return self.desde or self.inicio

    @cached_property
    def calendario(self) -> list[date]:
        """Os dias que a pessoa vê, ou só os que ainda podem mudar."""
        total = monthrange(self.inicio.year, self.inicio.month)[1] if self.mensal else self.semanas * 7
        dias = [self.inicio + timedelta(days=i) for i in range(total)]
        return [d for d in dias if d >= self.comeco]

    @cached_property
    def semanas_civis(self) -> list[list[date]]:
        """De segunda a domingo, inteiras. No mês, a primeira e a última podem ter dias de fora."""
        segunda, fim = self.comeco - timedelta(days=self.comeco.weekday()), self.calendario[-1]
        total = (fim - segunda).days // 7 + 1
        return [[segunda + timedelta(days=7 * s + i) for i in range(7)] for s in range(total)]

    @cached_property
    def horizonte(self) -> list[date]:
        """Os dias que o cálculo planeja: as semanas inteiras.

        Folga e hora se contam por semana. Sem planejar os dias de fora, todos trabalhariam até o dia 31 e faltaria
        gente no dia 1. Se o período anterior é conhecido, os dias antes do começo já aconteceram e ficam de fora.
        """
        dias = [d for semana in self.semanas_civis for d in semana]
        conhecido = self.desde or any(self.passado(p.id) for p in self.pessoas)
        return [d for d in dias if d >= self.comeco] if conhecido else dias

    def recortar(self, escala: Atribuicoes) -> Atribuicoes:
        dias = set(self.calendario)
        return {p: {d: x for d, x in postos.items() if d in dias} for p, postos in escala.items()}

    @cached_property
    def turno(self) -> dict[str, Turno]:
        return {t.id: t for t in self.turnos}

    def pedidos(self, dia: date) -> dict[tuple[str, str], int]:
        """(turno, função) -> quantas pessoas, só onde alguém é pedido."""
        if dia in self.dias_fechados:
            return {}
        return {
            (turno, funcao): semana[dia.weekday()]
            for funcao, por_turno in self.necessidade.items()
            for turno, semana in por_turno.items()
            if turno in self.turno and semana[dia.weekday()] > 0
        }

    def trabalho(self, turno: str) -> int:
        return self.turno[turno].trabalho(self.regras.hora_noturna_reduzida)

    def turno_cabe_no_dia(self, turno: str, dia: date) -> bool:
        return self.trabalho(turno) <= self.regras.diaria(dia) + self.regras.extra_diaria_max_min

    def passado(self, pessoa: str) -> dict[date, str]:
        """Turnos dos dias antes do período que alguma regra ainda olha: 14, ou mais se couberem mais domingos."""
        limite = self.comeco - timedelta(days=max(14, 7 * self.regras.domingos_seguidos_max))
        return {d: t for d, t in self.anterior.get(pessoa, {}).items() if limite <= d < self.comeco and t in self.turno}
