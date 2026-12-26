import type { Dia, Pessoa, Turno } from './tipos'

export const DIAS: Dia[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom']
export const DIAS_LONGOS: Record<Dia, string> = {
  seg: 'segunda',
  ter: 'terça',
  qua: 'quarta',
  qui: 'quinta',
  sex: 'sexta',
  sab: 'sábado',
  dom: 'domingo',
}
export const DIAS_CURTOS: Record<Dia, string> = { ...DIAS_LONGOS, ...{ seg: 'seg', ter: 'ter', qua: 'qua', qui: 'qui', sex: 'sex', sab: 'sáb', dom: 'dom' } }

// Meio-dia UTC: nenhuma conta de dia muda com fuso ou horário de verão.
const data = (iso: string) => new Date(`${iso}T12:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)

export function somar(dia: string, n: number): string {
  const d = data(dia)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}

export const indiceDaSemana = (dia: string) => (data(dia).getUTCDay() + 6) % 7
export const diaDaSemana = (dia: string): Dia => DIAS[indiceDaSemana(dia)]!
export const segundaDe = (dia: string) => somar(dia, -indiceDaSemana(dia))
export const fimDeSemana = (dia: string) => indiceDaSemana(dia) > 4

export function hoje(): string {
  const d = new Date()
  return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12)))
}

/** Um mês do calendário, ou semanas inteiras a partir de uma segunda-feira. */
export interface Periodo {
  inicio: string
  semanas: number
  mensal?: boolean
}
export type Modo = 'mensal' | 'quinzenal' | 'semanal'
export const NOME_DO_MODO: Record<Modo, string> = { mensal: 'Mensal', quinzenal: 'Quinzenal', semanal: 'Semanal' }
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** O dia 1 do mês que fica `n` meses adiante. */
function mesAdiante(dia: string, n: number): string {
  const d = data(`${dia.slice(0, 7)}-01`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return iso(d)
}

/** null é um plano antigo, de 3 a 6 semanas. */
export const modoDe = (p: Periodo): Modo | null => (p.mensal ? 'mensal' : p.semanas === 2 ? 'quinzenal' : p.semanas === 1 ? 'semanal' : null)

export const ultimoDia = (p: Periodo) => (p.mensal ? somar(mesAdiante(p.inicio, 1), -1) : somar(p.inicio, p.semanas * 7 - 1))

export const nomeDoPeriodo = (p: Periodo) =>
  p.mensal ? `${MESES[Number(p.inicio.slice(5, 7)) - 1]} de ${p.inicio.slice(0, 4)}` : `${completa(p.inicio)} a ${completa(ultimoDia(p))}`

/** O período `n` passos adiante, do mesmo tamanho. */
export const passar = (p: Periodo, n: number): Periodo => ({ ...p, inicio: p.mensal ? mesAdiante(p.inicio, n) : somar(p.inicio, n * p.semanas * 7) })

/** O mesmo pedaço do calendário em outro modo. O mês é o que tem a maior parte das semanas. */
export const noModo = (p: Periodo, modo: Modo): Periodo =>
  modo === 'mensal'
    ? { inicio: p.mensal ? p.inicio : mesAdiante(somar(p.inicio, Math.floor((p.semanas * 7 - 1) / 2)), 0), semanas: 1, mensal: true }
    : { inicio: segundaDe(p.inicio), semanas: modo === 'quinzenal' ? 2 : 1, mensal: false }

export function calendario(p: Periodo): string[] {
  const fim = ultimoDia(p)
  const dias = [p.inicio]
  while (dias.at(-1)! < fim) dias.push(somar(dias.at(-1)!, 1))
  return dias
}

/** De segunda a domingo. null é dia que não está na lista: a ponta do mês, ou o que o filtro tirou. */
export function porSemana(dias: string[]): (string | null)[][] {
  const semanas = new Map<string, (string | null)[]>()
  for (const d of dias) {
    const segunda = segundaDe(d)
    if (!semanas.has(segunda)) semanas.set(segunda, Array<null>(7).fill(null))
    semanas.get(segunda)![indiceDaSemana(d)] = d
  }
  return [...semanas.values()]
}

/** O dia abre uma semana nova na lista, e leva um traço antes dele. */
export const abreSemana = (dias: string[], i: number) => i > 0 && segundaDe(dias[i]!) !== segundaDe(dias[i - 1]!)

export interface SemanaDoPeriodo {
  segunda: string
  nome: string
  datas: string
  quando: 'atual' | 'próxima' | null
}

/** As semanas do período, com o nome que se fala: 1ª, 2ª, 3ª. */
export function semanasDe(dias: string[]): SemanaDoPeriodo[] {
  const esta = segundaDe(hoje())
  return porSemana(dias).map((s, i, todas) => {
    const [de, ate] = [s.find(Boolean)!, s.findLast(Boolean)!]
    const segunda = segundaDe(de)
    return {
      segunda,
      nome: todas.length > 1 ? `${i + 1}ª semana` : 'Semana',
      datas: de === ate ? curta(de) : de.slice(5, 7) === ate.slice(5, 7) ? `${de.slice(8)} a ${curta(ate)}` : `${curta(de)} a ${curta(ate)}`,
      quando: segunda === esta ? 'atual' : segunda === somar(esta, 7) ? 'próxima' : null,
    }
  })
}

export const curta = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`
export const completa = (dia: string) => `${curta(dia)}/${dia.slice(0, 4)}`
export const porExtenso = (dia: string) => `${DIAS_LONGOS[diaDaSemana(dia)]}, ${curta(dia)}`

export const duracao = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`

export function minutos(hora: string): number {
  const [h = 0, m = 0] = hora.split(':').map(Number)
  return h * 60 + m
}

export const relogio = (min: number) =>
  `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/** Os períodos trabalhados, em minutos do dia, com o intervalo no meio. Só para desenhar. */
export function trechos(t: Turno): [number, number][] {
  const a = minutos(t.inicio)
  const fim = minutos(t.fim)
  const b = fim > a ? fim : fim + 1440
  const meio = Math.floor((a + b - t.intervalo) / 2)
  return t.intervalo ? [[a, meio], [meio + t.intervalo, b]] : [[a, b]]
}

/** Férias, curso, documento vencido: o dia não é trabalho nem folga. */
export function ausente(p: Pessoa, dia: string): string | null {
  const ausencia = p.ausencias.find((a) => a.de <= dia && dia <= a.ate)
  if (ausencia) return ausencia.motivo || 'ausência'
  if (p.validade_documento && dia > p.validade_documento) return 'documento vencido'
  return null
}

/** Por que a pessoa não pode trabalhar neste dia, ou null. */
export function impedimento(p: Pessoa, dia: string): string | null {
  const motivo = ausente(p, dia)
  if (motivo) return motivo
  if (p.dias_indisponiveis.includes(diaDaSemana(dia))) return 'indisponível'
  return null
}
