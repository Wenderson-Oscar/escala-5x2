import { feriadosDe } from './historico'
import { segundaDe, somar, ultimoDia } from './tempo'
import type { CampoDaLei, Conferencia, ContaDaLista, ConviteAberto, Diagnostico, Entrada, Eu, Historico, MinhaEscala, Pessoa, Plano, PorDia, Posto, Regras, Resumo, Sessao } from './tipos'

/** Um erro que o servidor explicou. `codigo` 0 é servidor que não respondeu. */
export class Erro extends Error {
  constructor(
    texto: string,
    readonly codigo: number,
  ) {
    super(texto)
  }
}

export async function pedir(caminho: string, corpo?: unknown, sinal?: AbortSignal): Promise<Response> {
  let resposta: Response
  try {
    resposta = await fetch(`/api/${caminho}`, {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: sinal,
    })
  } catch (erro) {
    if (sinal?.aborted) throw erro
    throw new Erro('O servidor não respondeu. Veja se o programa ainda está aberto.', 0)
  }
  if (!resposta.ok) {
    const { erro } = await resposta.json().catch(() => ({ erro: null }))
    throw new Erro(erro ?? 'O servidor não conseguiu responder. Tente de novo.', resposta.status)
  }
  return resposta
}

const json = async <T>(caminho: string, corpo?: unknown, sinal?: AbortSignal): Promise<T> =>
  (await pedir(caminho, corpo, sinal)).json()

type Enviado = Entrada & { feriados: string[] }

/** Só o que o cálculo precisa. */
export function entrada(p: Plano): Enviado {
  const { nome, inicio, semanas, mensal, funcoes, turnos, pessoas, necessidade, dias_fechados, regras, regras_da_equipe, anterior } = p
  return { nome, inicio, semanas, mensal: !!mensal, funcoes, turnos, pessoas, necessidade, dias_fechados, regras, regras_da_equipe, anterior, feriados: feriadosDe(p) }
}

export function resumir(x: unknown): string {
  const texto = JSON.stringify(x)
  let h = 5381
  for (let i = 0; i < texto.length; i++) h = ((h * 33) ^ texto.charCodeAt(i)) >>> 0
  return `${texto.length}-${h}`
}

/** Muda quando muda qualquer coisa que o servidor confere. */
export const marcaDe = (p: Plano) => resumir({ ...entrada(p), nome: '' })

/** Muda só quando muda o que faria este período ser calculado de outro jeito: férias de julho não mexem em março. */
export function assinatura(p: Plano): string {
  const [de, ate] = [segundaDe(p.inicio), somar(segundaDe(ultimoDia(p)), 6)]
  const funcao = (f: string) => p.funcoes.indexOf(f)
  return resumir([
    p.inicio,
    p.mensal ? 'mes' : p.semanas,
    p.turnos.map((t) => [t.id, t.inicio, t.fim, t.intervalo]),
    p.pessoas.map((x) => [
      x.id,
      x.funcoes.map(funcao),
      x.carga_semanal,
      x.turnos,
      x.dias_indisponiveis,
      x.ausencias.filter((a) => a.de <= ate && a.ate >= de).map((a) => [a.de, a.ate]),
      x.validade_documento && x.validade_documento < ate ? x.validade_documento : null,
    ]),
    Object.entries(p.necessidade)
      .map(([f, m]) => [funcao(f), m] as const)
      .toSorted((a, b) => a[0] - b[0]),
    p.dias_fechados.filter((d) => d >= p.inicio && d <= ultimoDia(p)).toSorted(),
    p.regras,
    p.regras_da_equipe,
  ])
}

export interface Exemplo {
  plano: Entrada
  atribuicoes: PorDia<Posto> | null
  em_ordem: Resumo
}

export interface Importacao {
  pessoas: Pessoa[]
  erros: { linha: number; coluna: string; mensagem: string }[]
  colunas_ignoradas: string[]
}

export const api = {
  regras: () => json<{ campos: CampoDaLei[]; padrao: Regras }>('regras'),
  exemplos: () => json<{ id: string; nome: string; resumo: string }[]>('exemplos'),
  exemplo: (id: string) => json<Exemplo>(`exemplos/${id}`),
  diagnostico: (p: Plano, s?: AbortSignal) => json<Diagnostico>('diagnostico', entrada(p), s),
  conferir: (p: Plano, atribuicoes: PorDia<Posto>, s?: AbortSignal) =>
    json<Conferencia>('conferir', { plano: entrada(p), atribuicoes }, s),
  trocas: (p: Plano, atribuicoes: PorDia<Posto>, pessoa: string, data: string) =>
    json<{ posto: Posto; problemas: string[] }[]>('opcoes', { plano: entrada(p), atribuicoes, pessoa, data }),
  quemCobre: (p: Plano, atribuicoes: PorDia<Posto>, data: string, posto: Posto) =>
    json<{ pessoa: string; problemas: string[] }[]>('opcoes', { plano: entrada(p), atribuicoes, data, posto }),
  importar: async (arquivo: File, turnos: Record<string, string>) => {
    const bytes = new Uint8Array(await arquivo.arrayBuffer())
    if (bytes.length > 2_000_000) throw new Error('O arquivo é grande demais para uma lista de equipe.')
    let bruto = ''
    for (let i = 0; i < bytes.length; i += 8192) bruto += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return json<Importacao>('importar', { arquivo: btoa(bruto), turnos })
  },
  exportar: async (p: Plano, atribuicoes: PorDia<Posto>) =>
    (await pedir('exportar', { plano: entrada(p), atribuicoes })).blob(),
  parar: (id: string) => pedir(`parar/${id}`, {}),

  sessao: () => json<Sessao>('sessao'),
  contaInicial: (dados: { nome: string; login: string; senha: string }) => pedir('conta-inicial', dados),
  entrar: (login: string, senha: string) => pedir('entrar', { login, senha }),
  sair: () => pedir('sair', {}),
  trocarSenha: (atual: string, nova: string) => pedir('senha', { atual, nova }),
  contas: () => json<{ contas: ContaDaLista[]; convites: ConviteAberto[] }>('contas'),
  /** Com `conta`, é um link para escolher outra senha. */
  convidar: (dados: { papel?: 'gestor' | 'colaborador'; nome?: string; equipe?: string; pessoa?: string; conta?: string }) => json<{ chave: string; dias: number }>('convites', dados),
  convite: (chave: string) => json<{ nome: string; papel: Eu['papel']; login: string | null }>('convite', { chave }),
  aceitar: (chave: string, login: string, senha: string) => pedir('convite/aceitar', { chave, login, senha }),
  cancelarConvite: (id: string) => pedir(`convites/${id}/apagar`, {}),
  mudarConta: (id: string, dados: { nome: string; login: string }) => pedir(`contas/${id}`, dados),
  apagarConta: (id: string) => pedir(`contas/${id}/apagar`, {}),
  /** Contas, equipes e escalas. O servidor volta a ficar como novo. */
  apagarTudo: (senha: string) => pedir('apagar-tudo', { senha }),
  minhaEscala: () => json<MinhaEscala>('minha-escala'),
}

export type Evento =
  | { tipo: 'fila' }
  | { tipo: 'comeco'; limite: number }
  | { tipo: 'progresso'; segundos: number; faltas: number }
  | { tipo: 'resultado'; atribuicoes: PorDia<Posto>; em_ordem: Resumo; otima: boolean; segundos: number }
  | { tipo: 'erro'; erro: string }

/** Com `desde`, só os dias a partir dele podem mudar. */
export async function* calcular(id: string, p: Plano, extra: { historico: Record<string, Historico>; desde?: string }, lote: boolean, sinal: AbortSignal): AsyncGenerator<Evento> {
  const corpo = { id, plano: { ...entrada(p), ...extra }, ajustes: p.resultado?.ajustes ?? {}, lote }
  const leitor = (await pedir('calcular', corpo, sinal)).body!.pipeThrough(new TextDecoderStream()).getReader()
  let resto = ''
  for (;;) {
    const { value, done } = await leitor.read()
    if (done) return
    const linhas = (resto + value).split('\n')
    resto = linhas.pop() ?? ''
    for (const linha of linhas) if (linha) yield JSON.parse(linha)
  }
}

export function baixar(conteudo: Blob | string, nome: string) {
  const blob = typeof conteudo === 'string' ? new Blob([conteudo], { type: 'application/json' }) : conteudo
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
