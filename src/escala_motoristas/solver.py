"""O modelo de otimização (OR-Tools CP-SAT).

O dia de cada motorista é um caminho: uma primeira viagem, as ligações "depois desta, aquela" e uma
última. Nessa forma, início, fim, espera paga e intervalo da dupla pegada são somas simples, e o modelo
fica muito menor do que listar todas as combinações de viagens possíveis.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from ortools.sat.python import cp_model

from .jornadas import Jornada, montar_jornada
from .modelos import Problema, Viagem

# A ordem de grandeza é a prioridade: primeiro cobrir, depois reduzir extra, depois o conforto.
PESO_DESCOBERTA = 100_000
PESO_MINUTO_EXTRA = 20
PESO_JORNADA_ABERTA = 1_000
PESO_DOMINGO_REPETIDO = 400
PESO_LINHA_DIFERENTE = 30
PESO_DESEQUILIBRIO = 1


@dataclass(frozen=True)
class Escala:
    atribuicoes: dict[tuple[str, date], Jornada]
    descobertas: tuple[Viagem, ...]
    situacao: str


class _Dia:
    """As variáveis de um motorista num dia."""

    def __init__(self, m: cp_model.CpModel, problema: Problema, motorista, dia: date):
        r = problema.regras
        self.viagens = [v for v in problema.viagens_do_dia(dia) if motorista.conhece(v.linha)]
        if motorista.impedimento(dia):
            self.viagens = []
        nome = f"{motorista.id}_{dia}"
        self.faz = {v.id: m.new_bool_var(f"faz_{nome}_{v.id}") for v in self.viagens}
        self.primeira = {v.id: m.new_bool_var(f"pri_{nome}_{v.id}") for v in self.viagens}
        self.ultima = {v.id: m.new_bool_var(f"ult_{nome}_{v.id}") for v in self.viagens}
        self.liga: dict[tuple[str, str], cp_model.IntVar] = {}
        espera_paga = {}
        for a in self.viagens:
            for b in self.viagens:
                espera = b.inicio - a.fim
                if espera < r.troca_entre_viagens_min or b.fim - a.inicio > r.amplitude_max_min:
                    continue
                if espera > r.espera_paga_ate_min and not r.permite_dupla_pegada:
                    continue
                self.liga[a.id, b.id] = m.new_bool_var(f"liga_{nome}_{a.id}_{b.id}")
                espera_paga[a.id, b.id] = espera if espera <= r.espera_paga_ate_min else 0

        entra, sai = defaultdict(list), defaultdict(list)
        for (a, b), var in self.liga.items():
            sai[a].append(var)
            entra[b].append(var)
        for v in self.viagens:
            m.add(self.primeira[v.id] + sum(entra[v.id]) == self.faz[v.id])
            m.add(self.ultima[v.id] + sum(sai[v.id]) == self.faz[v.id])

        self.trabalha = m.new_bool_var(f"trabalha_{nome}")
        m.add(cp_model.LinearExpr.sum(list(self.primeira.values())) == self.trabalha)
        if not self.viagens:
            m.add(self.trabalha == 0)
        for var in self.faz.values():
            m.add_implication(var, self.trabalha)

        def soma(pares) -> cp_model.LinearExprT:
            pares = list(pares)
            return cp_model.LinearExpr.weighted_sum([v for v, _ in pares], [c for _, c in pares])

        self.inicio = soma((self.primeira[v.id], v.inicio - r.preparo_antes_min) for v in self.viagens)
        self.fim = soma((self.ultima[v.id], v.fim + r.encerramento_depois_min) for v in self.viagens)
        fixo = r.preparo_antes_min + r.encerramento_depois_min
        self.trabalho = (
            soma((self.faz[v.id], v.fim - v.inicio) for v in self.viagens)
            + soma((self.liga[k], espera_paga[k]) for k in self.liga)
            + fixo * self.trabalha
        )
        self.extra = m.new_int_var(0, r.extra_diaria_max_min, f"extra_{nome}")
        m.add(self.trabalho <= r.jornada_normal_min + self.extra)
        m.add(self.fim - self.inicio <= r.amplitude_max_min)
        m.add(cp_model.LinearExpr.sum(list(self.faz.values())) <= r.viagens_por_jornada_max)

    def sugerir(self, m: cp_model.CpModel, jornada: Jornada | None) -> None:
        feitas = [v.id for v in jornada.viagens] if jornada else []
        pares = set(zip(feitas, feitas[1:], strict=False))
        for vid in self.faz:
            m.add_hint(self.faz[vid], vid in feitas)
            m.add_hint(self.primeira[vid], bool(feitas) and vid == feitas[0])
            m.add_hint(self.ultima[vid], bool(feitas) and vid == feitas[-1])
        for par, var in self.liga.items():
            m.add_hint(var, par in pares)
        m.add_hint(self.trabalha, bool(feitas))


def _calcular_partida(m: cp_model.CpModel) -> cp_model.CpSolver | None:
    """Fixa as escolhas da partida, calcula o resto e devolve tudo ao modelo como sugestão completa.

    Com a sugestão completa o solver já começa com uma solução na mão. Se o tempo acabar antes de ele achar
    outra melhor, esta é a resposta.
    """
    solver = cp_model.CpSolver()
    solver.parameters.fix_variables_to_their_hinted_value = True
    solver.parameters.max_time_in_seconds = 10
    solver.parameters.num_workers = 1
    if solver.solve(m) not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None  # a partida quebra alguma regra
    m.clear_hints()
    for i in range(len(m.proto.variables)):
        var = m.get_int_var_from_proto_index(i)
        m.add_hint(var, solver.value(var))
    return solver


def resolver(
    problema: Problema,
    segundos: float = 30,
    semente: int = 7,
    trabalhadores: int = 8,
    partida: Escala | None = None,
) -> Escala:
    """`partida` é uma escala já pronta (a manual, por exemplo).

    Se ela respeita as regras, o resultado nunca é pior do que ela.
    """
    r = problema.regras
    m = cp_model.CpModel()
    calendario = problema.calendario
    quadro = {(mo.id, d): _Dia(m, problema, mo, d) for mo in problema.motoristas for d in calendario}
    custo = []

    quem_faz = defaultdict(list)
    for dia in quadro.values():
        for vid, var in dia.faz.items():
            quem_faz[vid].append(var)
    descoberta = {}
    for viagem in problema.viagens:
        # Descobrir uma viagem é caríssimo, mas possível: melhor entregar a escala e apontar o buraco
        # do que responder só "impossível".
        descoberta[viagem.id] = m.new_bool_var(f"descoberta_{viagem.id}")
        m.add_exactly_one([*quem_faz[viagem.id], descoberta[viagem.id]])
        custo.append(PESO_DESCOBERTA * descoberta[viagem.id])

    totais = []
    for motorista in problema.motoristas:
        dias = [quadro[motorista.id, d] for d in calendario]
        for hoje, amanha in zip(dias, dias[1:], strict=False):
            # Sem jornada amanhã, a soma extra de três dias desliga a regra.
            m.add(hoje.fim + r.descanso_entre_jornadas_min <= 1440 + amanha.inicio + 3 * 1440 * (1 - amanha.trabalha))
        janela = r.dias_seguidos_max + 1
        for i in range(len(dias) - janela + 1):
            m.add(sum(d.trabalha for d in dias[i : i + janela]) <= r.dias_seguidos_max)

        for s in range(0, len(dias), 7):
            semana = dias[s : s + 7]
            m.add(sum(d.trabalha for d in semana) <= 7 - r.folgas_por_semana)
            # Hora extra da semana: o maior entre o que passou do limite semanal e a soma dos dias.
            extra = m.new_int_var(0, r.extra_semanal_max_min, f"extra_semana_{motorista.id}_{s}")
            m.add(extra >= sum(d.trabalho for d in semana) - r.jornada_semanal_min)
            m.add(extra >= sum(d.extra for d in semana))
            custo.append(PESO_MINUTO_EXTRA * extra)

        domingos = [quadro[motorista.id, d].trabalha for d in calendario if d.weekday() == 6]
        repetidos = m.new_int_var(0, len(domingos), f"domingos_{motorista.id}")
        m.add(repetidos >= sum(domingos) - 1)
        custo.append(PESO_DOMINGO_REPETIDO * repetidos)

        for linha in {v.linha for d in dias for v in d.viagens}:
            usa = m.new_bool_var(f"usa_{motorista.id}_{linha}")
            m.add_max_equality(usa, [d.faz[v.id] for d in dias for v in d.viagens if v.linha == linha])
            custo.append(PESO_LINHA_DIFERENTE * usa)

        custo.append(PESO_JORNADA_ABERTA * sum(d.trabalha for d in dias))
        # Equilíbrio só entre quem esteve disponível no período inteiro.
        if all(motorista.impedimento(d) is None for d in calendario):
            totais.append(sum(d.trabalho for d in dias))

    if len(totais) > 1:
        limite = 1440 * problema.dias
        maior, menor = m.new_int_var(0, limite, "maior"), m.new_int_var(0, limite, "menor")
        for total in totais:
            m.add(maior >= total)
            m.add(menor <= total)
        custo.append(PESO_DESEQUILIBRIO * (maior - menor))

    if partida:
        for chave, dia in quadro.items():
            dia.sugerir(m, partida.atribuicoes.get(chave))
        faltando = {v.id for v in partida.descobertas}
        for vid, var in descoberta.items():
            m.add_hint(var, vid in faltando)

    m.minimize(sum(custo))
    garantia = _calcular_partida(m) if partida else None
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = segundos
    solver.parameters.random_seed = semente
    solver.parameters.num_workers = trabalhadores
    situacao = solver.solve(m)
    achou = situacao in (cp_model.OPTIMAL, cp_model.FEASIBLE)
    if garantia and not (achou and solver.objective_value <= garantia.objective_value):
        solver, situacao, achou = garantia, cp_model.FEASIBLE, True
    if not achou:
        raise RuntimeError("O solver não achou escala no tempo dado. Aumente o tempo de cálculo.")

    atribuicoes = {}
    for chave, dia in quadro.items():
        feitas = [v for v in dia.viagens if solver.value(dia.faz[v.id])]
        if feitas:
            jornada = montar_jornada(feitas, r)
            if jornada is None:
                raise RuntimeError(f"Jornada impossível em {chave}: erro de modelagem.")
            atribuicoes[chave] = jornada
    sem_ninguem = tuple(v for v in problema.viagens if solver.value(descoberta[v.id]))
    return Escala(atribuicoes, sem_ninguem, "ótima" if situacao == cp_model.OPTIMAL else "viável")
