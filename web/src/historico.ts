/** Feriados e o que cada pessoa já trabalhou, para o cálculo dividir por igual ao longo do ano. */
import type { Conta, Historico, Pessoa, Plano, Turno } from './tipos'
import { DIAS, calendario, diaDaSemana, impedimento, somar, trechos } from './tempo'

const FIXOS: Record<string, string> = {
  '01-01': 'Ano-Novo',
  '04-21': 'Tiradentes',
  '05-01': 'Dia do Trabalho',
  '09-07': 'Independência',
  '10-12': 'Nossa Senhora Aparecida',
  '11-02': 'Finados',
  '11-15': 'Proclamação da República',
  '11-20': 'Consciência Negra',
  '12-25': 'Natal',
}

/** O domingo de Páscoa, pela conta do calendário gregoriano. */
function pascoa(ano: number): string {
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return `${ano}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`
}

const santas = new Map<string, string>()
function sextaSanta(ano: string): string {
  if (!santas.has(ano)) santas.set(ano, somar(pascoa(Number(ano)), -2))
  return santas.get(ano)!
}

/** O nome do feriado, ou null. */
export const feriado = (p: Pick<Plano, 'feriados_locais'>, d: string): string | null =>
  FIXOS[d.slice(5)] ?? (d === sextaSanta(d.slice(0, 4)) ? 'Sexta-feira Santa' : null) ?? p.feriados_locais.find((f) => f.data === d)?.nome ?? null

export const feriadosDe = (p: Plano) => calendario(p).filter((d) => feriado(p, d))

/** As noites que um turno alcança, em minutos desde a meia-noite do dia em que ele começa. */
const NOITES = [
  [0, 300],
  [1320, 1740],
  [2760, 3180],
] as const

/** Duas horas ou mais entre 22h e 5h, como o servidor conta. */
export const ehNoite = (t: Turno) =>
  trechos(t)
    .flatMap(([a, b]) => NOITES.map(([de, ate]) => Math.max(0, Math.min(b, ate) - Math.max(a, de))))
    .reduce((x, y) => x + y, 0) >= 120

/** Cada dia já escalado antes de `ate`, uma vez só, com o período que o contém. */
export function* diasFeitos(planos: Plano[], de: string, ate: string): Generator<[string, Plano]> {
  const vistos = new Set<string>()
  // O mês vale mais do que a semana avulsa que cai dentro dele.
  for (const p of planos.toSorted((a, b) => Number(!!b.mensal) - Number(!!a.mensal)))
    if (p.resultado)
      for (const d of calendario(p))
        if (d >= de && d < ate && !vistos.has(d)) {
          vistos.add(d)
          yield [d, p]
        }
}

/** O primeiro dia de cada pessoa. Antes dele não se conta nada: quem entrou em março não deve os domingos de janeiro. */
function estreias(planos: Plano[]): Map<string, string> {
  const primeiro = new Map<string, string>()
  for (const p of planos)
    for (const [id, dias] of Object.entries(p.resultado?.atribuicoes ?? {}))
      for (const d in dias) if (d < (primeiro.get(id) ?? '9')) primeiro.set(id, d)
  return primeiro
}

type Medida = keyof Historico | 'dias'
/** Por medida: se a pessoa podia, e se fez. */
type DoDia = Record<Medida, [podia: boolean, fez: boolean]>

/** Lê um dia de uma pessoa. Devolve null quando ele não conta para ela. */
export function leitor(planos: Plano[]): (p: Plano, x: Pessoa, d: string) => DoDia | null {
  const estreia = estreias(planos)
  const lidos = new Map<Plano, { daNoite: Set<string>; lugares: Map<string, { dia: boolean; noite: boolean }[]> }>()
  return (p, x, d) => {
    // Quem entrou depois de o período ser gerado não tem linha nele, e não deve o que não foi pedido.
    const dela = p.resultado!.atribuicoes[x.id]
    if (!dela || d < (estreia.get(x.id) ?? '9')) return null
    if (!lidos.has(p)) lidos.set(p, { daNoite: new Set(p.turnos.filter(ehNoite).map((t) => t.id)), lugares: new Map() })
    const { daNoite, lugares } = lidos.get(p)!
    if (!lugares.has(x.id)) {
      // Só podia trabalhar no domingo quem faz uma função que pede gente no domingo, num turno em que pode ficar.
      const pede = (turnos: Turno[], i: number) => turnos.some((t) => (!x.turnos || x.turnos.includes(t.id)) && x.funcoes.some((f) => p.necessidade[f]?.[t.id]?.[i]))
      const daMadrugada = p.turnos.filter((t) => daNoite.has(t.id))
      lugares.set(x.id, DIAS.map((_, i) => ({ dia: pede(p.turnos, i), noite: pede(daMadrugada, i) })))
    }
    const turno = dela[d]?.turno
    const lugar = lugares.get(x.id)![DIAS.indexOf(diaDaSemana(d))]!
    const livre = !p.dias_fechados.includes(d) && !impedimento(x, d)
    const [podia, fez, noite] = [!!turno || (livre && lugar.dia), !!turno, !!turno && daNoite.has(turno)]
    const [domingo, festa] = [diaDaSemana(d) === 'dom', !!feriado(p, d)]
    return { dias: [podia, fez], domingos: [podia && domingo, fez && domingo], feriados: [podia && festa, fez && festa], noites: [noite || (livre && lugar.noite), noite] }
  }
}

/** O que cada pessoa fez nos doze meses antes de `ate`. */
export function historicoDe(planos: Plano[], pessoas: Pessoa[], ate: string): Record<string, Historico> {
  const zero = (): Conta => ({ fez: 0, podia: 0 })
  const contas: Record<string, Historico> = {}
  const daEquipe = new Set(pessoas.map((p) => p.id))
  const ler = leitor(planos)
  for (const [d, p] of diasFeitos(planos, somar(ate, -365), ate))
    for (const x of p.pessoas) {
      const dia = daEquipe.has(x.id) && ler(p, x, d)
      if (!dia) continue
      const c = (contas[x.id] ??= { domingos: zero(), noites: zero(), feriados: zero() })
      for (const tipo of ['domingos', 'noites', 'feriados'] as const) {
        const [podia, fez] = dia[tipo]
        if (podia) c[tipo].podia++
        if (fez) c[tipo].fez++
      }
    }
  return contas
}
