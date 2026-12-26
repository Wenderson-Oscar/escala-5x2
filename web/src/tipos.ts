export type Dia = 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab' | 'dom'

export interface Turno {
  id: string
  nome: string
  inicio: string
  fim: string
  intervalo: number
}

export interface Ausencia {
  de: string
  ate: string
  motivo: string
}

export interface Pessoa {
  id: string
  nome: string
  funcoes: string[]
  carga_semanal: number
  turnos: string[] | null
  dias_indisponiveis: Dia[]
  ausencias: Ausencia[]
  validade_documento: string | null
}

export type Regras = Record<string, number | boolean | null>

export type RegraDaEquipe =
  | { tipo: 'nao_juntos'; id: string; pessoas: string[] }
  | { tipo: 'maximo_no_turno'; id: string; turno: string; vezes: number }
  | { tipo: 'folga_depois'; id: string; turno: string }

export interface Posto {
  turno: string
  funcao: string
}

/** pessoa -> data -> valor */
export type PorDia<T> = Record<string, Record<string, T>>

export interface Resumo {
  postos: number
  vazios: number
  reforcos: number
  extra: number
  escalados: number
}

export interface Resultado {
  atribuicoes: PorDia<Posto>
  /** O que foi mudado à mão. null é folga. */
  ajustes: PorDia<Posto | null>
  em_ordem: Resumo | null
  /** Os dados com que a escala foi calculada, para avisar quando ela ficar velha. */
  assinatura: string
}

export interface Entrada {
  nome: string
  inicio: string
  semanas: number
  /** O mês do calendário. Aqui `semanas` não conta. */
  mensal?: boolean
  funcoes: string[]
  turnos: Turno[]
  pessoas: Pessoa[]
  necessidade: Record<string, Record<string, number[]>>
  dias_fechados: string[]
  regras: Regras
  regras_da_equipe: RegraDaEquipe[]
  anterior: PorDia<string>
}

/** Feriado da cidade ou do estado. Os nacionais o programa já conhece. */
export interface Feriado {
  data: string
  nome: string
}

/** A escala de um período. Os períodos com o mesmo `equipe` dividem pessoas, turnos, vagas e regras. */
export interface Plano extends Entrada {
  id: string
  equipe: string
  feriados_locais: Feriado[]
  exemplo?: boolean
  /** Sem valor, trava sozinho quando o período termina. */
  travado?: boolean
  /** O colaborador já pode ver. Só existe com contas. */
  publicado?: boolean
  resultado: Resultado | null
}

export interface Conta {
  fez: number
  /** Em quantos dias destes a pessoa podia ter sido escalada. */
  podia: number
}
export type Historico = Record<'domingos' | 'noites' | 'feriados', Conta>

export interface Eu {
  id: string
  nome: string
  login: string
  papel: 'gestor' | 'colaborador'
}
export interface Sessao {
  /** Este servidor guarda contas. */
  contas: boolean
  /** Ainda não há nenhuma. */
  primeira: boolean
  eu: Eu | null
}
export interface ContaDaLista extends Eu {
  equipe: string | null
  pessoa: string | null
}
/** Um link que ninguém usou ainda. Com `conta`, é para trocar a senha dela. */
export interface ConviteAberto extends Omit<ContaDaLista, 'login'> {
  conta: string | null
}
export interface MinhaEscala {
  equipe: string
  pessoa: string
  periodos: { plano: Entrada & { feriados: string[] }; atribuicoes: PorDia<Posto>; numeros: NumerosDaPessoa }[]
}

export interface Violacao {
  regra: string
  detalhe: string
  pessoa: string | null
  data: string | null
}

export interface Falta {
  data: string
  turno: string
  funcao: string
  faltam: number
}

export interface NumerosDaPessoa {
  trabalho: number
  extra: number
  dias: number
  folgas: number
  domingos: number
  noites: number
  feriados: number
  /** `limite` é null na semana cortada pela virada do mês. */
  semanas: { trabalho: number; extra: number; limite: number | null; dias: number }[]
}

export interface Conferencia {
  violacoes: Violacao[]
  faltas: Falta[]
  pessoas: Record<string, NumerosDaPessoa>
  resumo: Resumo
}

export interface Aviso {
  grave: boolean
  onde: 'pessoas' | 'turnos'
  texto: string
  alvo: string | null
}

export interface Diagnostico {
  avisos: Aviso[]
  turnos: Record<string, { trabalho: number; noturno: number; extra: number }>
  capacidade: Record<string, { postos: number; minimo: number; tem: number }>
}

export interface CampoDaLei {
  campo: string
  grupo: string
  rotulo: string
  ajuda: string
  tipo: 'horas' | 'numero' | 'liga'
  automatico?: string
  min?: number
  max?: number
  limite?: number | boolean
  /** O limite que passa a valer numa data. */
  limite_depois?: { de: string; limite: number }
  sentido?: 'max' | 'min'
  fonte?: string
  link?: string
}
