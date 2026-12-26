/** Mudanças no plano. Tudo devolve um plano novo e mantém as referências entre as partes inteiras. */
import type { Entrada, Pessoa, Plano, PorDia, Posto, Turno } from './tipos'
import { type Periodo, calendario, hoje, indiceDaSemana, nomeDoPeriodo, somar, ultimoDia } from './tempo'

export const novoId = () => crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), '')

export function doExemplo(e: Entrada, atribuicoes: PorDia<Posto> | null): Plano {
  return {
    ...e,
    id: novoId(),
    equipe: novoId(),
    feriados_locais: [],
    exemplo: true,
    resultado: atribuicoes && { atribuicoes, ajustes: {}, em_ordem: null, assinatura: '' },
  }
}

/** As pessoas inventadas dos exemplos têm código curto, p1, p2. As que alguém criou ou importou, nunca. */
const inventada = (x: Pessoa) => /^p\d{1,3}$/.test(x.id)
/** Veio de um exemplo, mesmo que alguém já tenha gerado outros meses ou tirado parte da equipe. */
export const doExemploAinda = (planos: Plano[]) => planos.some((p) => p.pessoas.some(inventada) || (p.exemplo && !p.pessoas.length))

/** Só o que a pessoa escreveu: nenhum turno, função ou nome inventado. */
export const vazio = (nome: string, { inicio, semanas, mensal }: Periodo): Plano => ({
  id: novoId(),
  equipe: novoId(),
  feriados_locais: [],
  nome,
  inicio,
  semanas,
  mensal,
  funcoes: [],
  turnos: [],
  pessoas: [],
  necessidade: {},
  dias_fechados: [],
  regras: {},
  regras_da_equipe: [],
  anterior: {},
  resultado: null,
})

/** Quantos dias para trás alguma regra olha: 14, ou mais se couberem mais de dois domingos seguidos. */
const virada = (p: Plano) => Math.max(14, 7 * Number(p.regras.domingos_seguidos_max ?? 0))

/** Os turnos dos dias antes do começo, para o descanso, as folgas e os domingos valerem também na virada. */
export function anteriorDe(planos: Plano[], p: Plano, inicio: string): PorDia<string> {
  const n = virada(p)
  const dias = Array.from({ length: n }, (_, i) => somar(inicio, i - n))
  const escalas = planos.filter((p) => p.resultado).map((p) => ({ ...p, dias: new Set(calendario(p)) }))
  const anterior: PorDia<string> = {}
  for (const { id } of p.pessoas)
    for (const d of dias) {
      const escala = escalas.find((e) => e.dias.has(d))
      const turno = escala ? escala.resultado!.atribuicoes[id]?.[d]?.turno : planos.find((x) => x.anterior[id]?.[d])?.anterior[id]![d]
      if (turno) (anterior[id] ??= {})[d] = turno
    }
  return anterior
}

/** O plano com o fim do período anterior como ele está agora, e não como estava quando este plano nasceu. */
export function comVirada(p: Plano, planos: Plano[]): Plano {
  const anterior = anteriorDe([p, ...planos], p, p.inicio)
  const emTexto = (a: PorDia<string>) =>
    Object.entries(a)
      .flatMap(([id, dias]) => Object.entries(dias).map(([d, t]) => `${id} ${d} ${t}`))
      .toSorted()
      .join()
  return emTexto(anterior) === emTexto(p.anterior) ? p : { ...p, anterior }
}

export const mesmoPeriodo = (a: Periodo, b: Periodo) => nomeDoPeriodo(a) === nomeDoPeriodo(b)

/** Mesma equipe, turnos e regras noutro período. `planos` são os períodos já feitos desta equipe. */
export const emOutroPeriodo = (p: Plano, planos: Plano[], { inicio, semanas, mensal }: Periodo): Plano => ({
  ...p,
  id: novoId(),
  exemplo: false,
  travado: undefined,
  publicado: undefined,
  inicio,
  semanas,
  mensal,
  anterior: anteriorDe([p, ...planos], p, inicio),
  resultado: null,
})

// --- a equipe, que é uma só para todos os períodos ---

const DA_EQUIPE = ['nome', 'funcoes', 'turnos', 'pessoas', 'necessidade', 'regras', 'regras_da_equipe', 'feriados_locais'] as const
export type Equipe = Pick<Plano, (typeof DA_EQUIPE)[number]>

export const equipeDe = (p: Plano) => Object.fromEntries(DA_EQUIPE.map((k) => [k, p[k]])) as unknown as Equipe
export const mesmaEquipe = (a: Equipe, b: Equipe) => DA_EQUIPE.every((k) => a[k] === b[k])

export const terminou = (p: Periodo) => ultimoDia(p) < hoje()
/** Não muda mais, até alguém destravar. */
export const travado = (p: Plano) => p.travado ?? terminou(p)
/** Guarda a equipe como ela era: quem sai hoje não some da escala do mês passado. */
export const temCopiaPropria = (p: Plano) => p.travado === true || terminou(p)

/** O período com a equipe de agora. O que era de quem ou do que não existe mais sai da escala. */
export function adotar(p: Plano, equipe: Equipe): Plano {
  const [pessoas, turnos, funcoes] = [new Set(equipe.pessoas.map((x) => x.id)), new Set(equipe.turnos.map((x) => x.id)), new Set(equipe.funcoes)]
  const limpo = removerPessoas(p, new Set(p.pessoas.flatMap((x) => (pessoas.has(x.id) ? [] : x.id))))
  return { ...filtrarPostos(limpo, (x) => turnos.has(x.turno) && funcoes.has(x.funcao)), ...equipeDe(equipe as Plano) }
}

/** O período que diz como a equipe é hoje: o último que ainda acompanha as mudanças. */
export function modeloDaEquipe(planos: Plano[]): Plano {
  const ordem = planos.toSorted((a, b) => a.inicio.localeCompare(b.inicio))
  return ordem.findLast((p) => !temCopiaPropria(p)) ?? ordem.at(-1)!
}

/** Faz a mudança num período e leva o que é da equipe para os outros que ainda acompanham. */
export function mudarNaEquipe(planos: Plano[], id: string, f: (p: Plano) => Plano): Plano[] {
  const p = planos.find((x) => x.id === id)
  const novo = p && f(p)
  if (!p || !novo || novo === p) return planos
  const espalha = !mesmaEquipe(p, novo) && !temCopiaPropria(p)
  return planos.map((x) => {
    if (x === p) return novo
    if (!espalha || x.equipe !== p.equipe || temCopiaPropria(x)) return x
    // `f` também acerta a escala deste período: troca o nome de uma função, tira quem saiu.
    const { anterior, resultado } = f(x)
    return { ...x, ...equipeDe(novo), anterior, resultado }
  })
}

/** O período aberto quando se escolhe a equipe: o de hoje, ou o mais perto. */
export function maisPerto(planos: Plano[]): Plano | undefined {
  const ordem = planos.toSorted((a, b) => a.inicio.localeCompare(b.inicio))
  return ordem.find((p) => !terminou(p)) ?? ordem.at(-1)
}

/** Quantas pessoas a escala pede num dia, somando as funções. */
export const pedidas = (p: Plano, d: string, funcao = '') =>
  p.dias_fechados.includes(d)
    ? 0
    : p.funcoes
        .filter((f) => !funcao || f === funcao)
        .flatMap((f) => p.turnos.map((t) => p.necessidade[f]?.[t.id]?.[indiceDaSemana(d)] ?? 0))
        .reduce((a, b) => a + b, 0)

export function vagasVazias(p: Plano): number {
  const tem = new Map<string, number>()
  for (const dias of Object.values(p.resultado?.atribuicoes ?? {}))
    for (const [d, x] of Object.entries(dias)) {
      const k = `${d} ${x.turno} ${x.funcao}`
      tem.set(k, (tem.get(k) ?? 0) + 1)
    }
  let vazias = 0
  for (const d of calendario(p)) {
    if (p.dias_fechados.includes(d)) continue
    const i = indiceDaSemana(d)
    for (const f of p.funcoes) for (const t of p.turnos) vazias += Math.max(0, (p.necessidade[f]?.[t.id]?.[i] ?? 0) - (tem.get(`${d} ${t.id} ${f}`) ?? 0))
  }
  return vazias
}

const semChave = <T>(o: Record<string, T>, ...chaves: string[]) => semChaves(o, new Set(chaves))
const semChaves = <T>(o: Record<string, T>, chaves: Set<string>) => Object.fromEntries(Object.entries(o).filter(([k]) => !chaves.has(k))) as Record<string, T>

function filtrarPostos(p: Plano, fica: (x: Posto) => boolean): Plano {
  if (!p.resultado) return p
  const limpar = <T extends Posto | null>(m: PorDia<T>): PorDia<T> =>
    Object.fromEntries(
      Object.entries(m).map(([k, dias]) => [k, Object.fromEntries(Object.entries(dias).filter(([, x]) => !x || fica(x)))]),
    )
  const { atribuicoes, ajustes } = p.resultado
  return { ...p, resultado: { ...p.resultado, atribuicoes: limpar(atribuicoes), ajustes: limpar(ajustes) } }
}

/** Função escrita pela primeira vez numa pessoa passa a existir no plano. */
function comFuncoesNovas(p: Plano): Plano {
  const novas = [...new Set(p.pessoas.flatMap((x) => x.funcoes))].filter((f) => !p.funcoes.includes(f))
  return novas.length ? { ...p, funcoes: [...p.funcoes, ...novas] } : p
}

export function salvarPessoa(p: Plano, pessoa: Pessoa): Plano {
  const existe = p.pessoas.some((x) => x.id === pessoa.id)
  const pessoas = existe ? p.pessoas.map((x) => (x.id === pessoa.id ? pessoa : x)) : [...p.pessoas, pessoa]
  return comFuncoesNovas({ ...p, pessoas })
}

export function removerPessoas(p: Plano, ids: Set<string>): Plano {
  if (!ids.size) return p
  return {
    ...p,
    pessoas: p.pessoas.filter((x) => !ids.has(x.id)),
    regras_da_equipe: p.regras_da_equipe.filter((r) => r.tipo !== 'nao_juntos' || !r.pessoas.some((id) => ids.has(id))),
    anterior: semChaves(p.anterior, ids),
    resultado: p.resultado && {
      ...p.resultado,
      atribuicoes: semChaves(p.resultado.atribuicoes, ids),
      ajustes: semChaves(p.resultado.ajustes, ids),
    },
  }
}

/** Quem já está na equipe com o mesmo nome é atualizado; o resto entra. */
export function importarPessoas(p: Plano, novas: Pessoa[], trocarTudo: boolean): Plano {
  const chave = (s: string) => s.trim().toLocaleLowerCase('pt-BR')
  const ids = new Map(p.pessoas.map((x) => [chave(x.nome), x.id]))
  const lidas = novas.map((x) => ({ ...x, id: ids.get(chave(x.nome)) ?? x.id }))
  if (trocarTudo) {
    const ficam = new Set(lidas.map((x) => x.id))
    p = removerPessoas(p, new Set(p.pessoas.flatMap((x) => (ficam.has(x.id) ? [] : x.id))))
  }
  return lidas.reduce(salvarPessoa, p)
}

export function removerTurno(p: Plano, id: string): Plano {
  const semTurno = filtrarPostos(p, (x) => x.turno !== id)
  return {
    ...semTurno,
    turnos: p.turnos.filter((t) => t.id !== id),
    pessoas: p.pessoas.map((x) => {
      const turnos = x.turnos?.filter((t) => t !== id)
      return { ...x, turnos: turnos?.length ? turnos : null }
    }),
    necessidade: Object.fromEntries(Object.entries(p.necessidade).map(([f, m]) => [f, semChave(m, id)])),
    regras_da_equipe: p.regras_da_equipe.filter((r) => r.tipo === 'nao_juntos' || r.turno !== id),
  }
}

export const mudarTurno = (p: Plano, t: Turno): Plano => ({ ...p, turnos: p.turnos.map((x) => (x.id === t.id ? t : x)) })

export function renomearFuncao(p: Plano, de: string, para: string): Plano {
  const troca = (f: string) => (f === de ? para : f)
  const mapear = <T extends Posto | null>(m: PorDia<T>): PorDia<T> =>
    Object.fromEntries(
      Object.entries(m).map(([k, dias]) => [
        k,
        Object.fromEntries(Object.entries(dias).map(([d, x]) => [d, x && { ...x, funcao: troca(x.funcao) }])) as Record<string, T>,
      ]),
    )
  return {
    ...p,
    funcoes: p.funcoes.map(troca),
    pessoas: p.pessoas.map((x) => ({ ...x, funcoes: x.funcoes.map(troca) })),
    necessidade: Object.fromEntries(Object.entries(p.necessidade).map(([f, m]) => [troca(f), m])),
    resultado: p.resultado && {
      ...p.resultado,
      atribuicoes: mapear(p.resultado.atribuicoes),
      ajustes: mapear(p.resultado.ajustes),
    },
  }
}

/** Quem só faz esta função: sem ela, ficaria na equipe sem nada para fazer. */
export const soFazem = (p: Plano, funcao: string) => p.pessoas.filter((x) => x.funcoes.every((f) => f === funcao))

/** Quem só fazia esta passa a fazer `outra`. Sem `outra`, sai da equipe. */
export function removerFuncao(plano: Plano, funcao: string, outra?: string): Plano {
  const p = outra ? plano : removerPessoas(plano, new Set(soFazem(plano, funcao).map((x) => x.id)))
  return {
    ...filtrarPostos(p, (x) => x.funcao !== funcao),
    pessoas: p.pessoas.map((x) => {
      if (!x.funcoes.includes(funcao)) return x
      const funcoes = x.funcoes.filter((f) => f !== funcao)
      return { ...x, funcoes: funcoes.length ? funcoes : [outra!] }
    }),
    funcoes: p.funcoes.filter((f) => f !== funcao),
    necessidade: semChave(p.necessidade, funcao),
  }
}

export function pedir(p: Plano, funcao: string, turno: string, semana: number[]): Plano {
  return { ...p, necessidade: { ...p.necessidade, [funcao]: { ...p.necessidade[funcao], [turno]: semana } } }
}

/** Troca feita à mão num dia. Fica marcada para o próximo cálculo manter. */
export function ajustar(p: Plano, pessoa: string, dia: string, posto: Posto | null): Plano {
  if (!p.resultado) return p
  const { atribuicoes, ajustes } = p.resultado
  const dias = semChave(atribuicoes[pessoa] ?? {}, dia)
  if (posto) dias[dia] = posto
  return {
    ...p,
    resultado: {
      ...p.resultado,
      atribuicoes: { ...atribuicoes, [pessoa]: dias },
      ajustes: { ...ajustes, [pessoa]: { ...ajustes[pessoa], [dia]: posto } },
    },
  }
}

export function soltarAjuste(p: Plano, pessoa: string, dia: string): Plano {
  if (!p.resultado) return p
  const ajustes = { ...p.resultado.ajustes, [pessoa]: semChave(p.resultado.ajustes[pessoa] ?? {}, dia) }
  return { ...p, resultado: { ...p.resultado, ajustes } }
}

/** Trocas feitas à mão enquanto o cálculo rodava: ele não as conhecia, então entram por cima do resultado. */
export function reaplicar(novo: Plano, antes: Plano, agora: Plano): Plano {
  for (const [pessoa, dias] of Object.entries(agora.resultado?.ajustes ?? {}))
    for (const [dia, posto] of Object.entries(dias))
      if (antes.resultado?.ajustes[pessoa]?.[dia] !== posto) novo = ajustar(novo, pessoa, dia, posto)
  return novo
}

export const quantosAjustes = (p: Plano) =>
  Object.values(p.resultado?.ajustes ?? {}).reduce((n, dias) => n + Object.keys(dias).length, 0)

/** Um arquivo salvo por este programa, com um período ou com todos os da equipe, ou erro explicado. */
export function lerCopia(texto: string): Plano[] {
  let bruto: { planos?: Partial<Plano>[] } & Partial<Plano>
  try {
    bruto = JSON.parse(texto)
  } catch {
    throw new Error('Este arquivo não é uma cópia de plano.')
  }
  const equipe = novoId()
  const planos = (bruto?.planos ?? [bruto]).map((p): Plano => {
    if (!p?.inicio || !p.semanas || ![p.pessoas, p.turnos, p.funcoes].every(Array.isArray)) throw new Error('Este arquivo não é uma cópia de plano.')
    return { ...vazio(p.nome ?? 'Plano', { inicio: p.inicio, semanas: p.semanas, mensal: p.mensal }), ...p, id: novoId(), equipe, publicado: undefined }
  })
  if (!planos.length) throw new Error('Este arquivo não é uma cópia de plano.')
  return planos
}
