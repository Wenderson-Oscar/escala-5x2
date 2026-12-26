/** Onde os planos ficam: neste navegador, ou no banco do servidor quando há contas. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Erro, assinatura, pedir, resumir } from './api'
import { feriadosDe } from './historico'
import { type Equipe, equipeDe, mesmaEquipe, modeloDaEquipe, novoId, temCopiaPropria } from './plano'
import type { Plano } from './tipos'

export interface Guardado {
  planos: Plano[]
  atual: string
}

const GAVETA = 'escala-5x2'
/** Com contas, o navegador só lembra qual escala estava aberta. */
const ABERTA = 'escala-5x2-aberta'

// --- neste navegador ----------------------------------------------------------

/** Como a escala era marcada antes de os meses dividirem a equipe. */
const assinaturaAntiga = ({ inicio, semanas, mensal, funcoes, turnos, pessoas, necessidade, dias_fechados, regras, regras_da_equipe, anterior }: Plano) =>
  resumir({ nome: '', inicio, semanas, ...(mensal && { mensal }), funcoes, turnos, pessoas, necessidade, dias_fechados, regras, regras_da_equipe, anterior })

/** Antes, cada mês tinha a sua cópia da equipe, e o que os ligava era o nome do plano. */
function comEquipe(planos: Plano[]): Plano[] {
  if (planos.every((p) => p.equipe)) return planos
  const ids = new Map<string, string>()
  const novos = planos.map((p): Plano => {
    if (!ids.has(p.nome)) ids.set(p.nome, novoId())
    const novo = { ...p, equipe: p.equipe ?? ids.get(p.nome)!, feriados_locais: p.feriados_locais ?? [] }
    const emDia = p.resultado?.assinatura === assinaturaAntiga(p)
    return emDia ? { ...novo, resultado: { ...p.resultado!, assinatura: assinatura(novo) } } : novo
  })
  // O mês em que a equipe já era outra fica travado, com a equipe que ele tinha.
  return novos.map((p) => {
    const modelo = modeloDaEquipe(novos.filter((x) => x.equipe === p.equipe))
    if (JSON.stringify(equipeDe(modelo)) !== JSON.stringify(equipeDe(p))) return { ...p, travado: true }
    return { ...p, ...equipeDe(modelo) }
  })
}

export function lerDoNavegador(): Guardado | null {
  try {
    const g = JSON.parse(localStorage.getItem(GAVETA) ?? 'null') as Guardado | null
    // Lista vazia é de quem apagou tudo: não volta o exemplo no lugar.
    return g?.planos ? { planos: juntarEquipes(comEquipe(g.planos)), atual: g.atual } : null
  } catch {
    return null
  }
}

/** Do arquivo, cada período volta com a sua cópia. As iguais viram uma só, para a tela saber que são a mesma. */
function juntarEquipes(planos: Plano[]): Plano[] {
  const modelos = new Map<string, { texto: string; equipe: Equipe }>()
  return planos.map((p) => {
    if (temCopiaPropria(p)) return p
    const texto = JSON.stringify(equipeDe(p))
    const m = modelos.get(p.equipe)
    if (!m) modelos.set(p.equipe, { texto, equipe: equipeDe(p) })
    return m?.texto === texto ? { ...p, ...m.equipe } : p
  })
}

const guardarNoNavegador = (g: Guardado) => localStorage.setItem(GAVETA, JSON.stringify({ planos: g.planos, atual: g.atual }))

/** Quem apagou tudo não quer ver de volta o que este navegador tinha antes da conta. */
export const esvaziarNavegador = () => guardarNoNavegador({ planos: [], atual: '' })

export const abertaPorUltimo = () => localStorage.getItem(ABERTA)

// --- no servidor --------------------------------------------------------------

type DadosDoPeriodo = Omit<Plano, 'id' | 'equipe' | 'publicado' | keyof Equipe> & { propria?: Equipe }
interface Lido {
  versao: number
  equipes: { id: string; versao: number; dados: Equipe }[]
  periodos: { id: string; versao: number; equipe: string; publicado: boolean; dados: DadosDoPeriodo }[]
}

/** O que está no banco, do jeito que esta tela o conhece. Manda só o que mudou. */
export class Cofre {
  private versao = 0
  private gravacoes = 0
  private equipes = new Map<string, { versao: number; dados: Equipe }>()
  private periodos = new Map<string, { versao: number; plano: Plano; propria: boolean }>()

  async ler(): Promise<Plano[]> {
    const lido = (await (await pedir('dados')).json()) as Lido
    return this.usar(lido)
  }

  private usar(lido: Lido): Plano[] {
    this.versao = lido.versao
    this.equipes = new Map(lido.equipes.map((e) => [e.id, { versao: e.versao, dados: { ...e.dados, feriados_locais: e.dados.feriados_locais ?? [] } }]))
    this.periodos = new Map(
      lido.periodos.map(({ id, versao, equipe, publicado, dados: { propria, ...dados } }) => {
        const plano = { ...dados, ...(propria ?? this.equipes.get(equipe)!.dados), id, equipe, publicado } as Plano
        return [id, { versao, plano, propria: !!propria }]
      }),
    )
    return [...this.periodos.values()].map((x) => x.plano)
  }

  private mudancas(planos: Plano[]) {
    const equipes = [...new Set(planos.map((p) => p.equipe))].flatMap((id) => {
      const dados = equipeDe(modeloDaEquipe(planos.filter((p) => p.equipe === id)))
      const antes = this.equipes.get(id)
      return antes && mesmaEquipe(antes.dados, dados) ? [] : [{ id, versao: antes?.versao ?? null, dados }]
    })
    const periodos = planos.filter((p) => {
      const antes = this.periodos.get(p.id)
      return antes?.plano !== p || antes.propria !== temCopiaPropria(p)
    })
    const ficam = new Set(planos.map((p) => p.id))
    const apagar = [...this.periodos.keys()].filter((id) => !ficam.has(id))
    return { equipes, periodos, apagar }
  }

  /** Ainda há algo que o banco não tem. */
  falta(planos: Plano[]): boolean {
    const { equipes, periodos, apagar } = this.mudancas(planos)
    return equipes.length + periodos.length + apagar.length > 0
  }

  async gravar(planos: Plano[]): Promise<void> {
    const { equipes, periodos, apagar } = this.mudancas(planos)
    const linhas = periodos.map((p) => {
      const { id, equipe, publicado, nome, funcoes, turnos, pessoas, necessidade, regras, regras_da_equipe, feriados_locais, ...dados } = p
      const propria = temCopiaPropria(p) ? { nome, funcoes, turnos, pessoas, necessidade, regras, regras_da_equipe, feriados_locais } : undefined
      // Os feriados vão prontos: é o servidor que conta os da página do colaborador.
      return { id, equipe, publicado: !!publicado, inicio: p.inicio, versao: this.periodos.get(id)?.versao ?? null, dados: { ...dados, propria, feriados: feriadosDe(p) } }
    })
    this.gravacoes++
    const { versao } = (await (await pedir('dados', { equipes, periodos: linhas, apagar })).json()) as { versao: number }
    for (const e of equipes) this.equipes.set(e.id, { versao, dados: e.dados })
    for (const p of periodos) this.periodos.set(p.id, { versao, plano: p, propria: temCopiaPropria(p) })
    for (const id of apagar) this.periodos.delete(id)
    const ficam = new Set(planos.map((p) => p.equipe))
    for (const id of this.equipes.keys()) if (!ficam.has(id)) this.equipes.delete(id)
    // Se pulou um número, outra pessoa gravou no meio: a próxima conferida vai buscar.
    if (versao === this.versao + 1) this.versao = versao
  }

  async mudouLa(): Promise<boolean> {
    return ((await (await pedir('versao')).json()) as { versao: number }).versao !== this.versao
  }

  /** O que há de novo no banco, ou null se nesse meio-tempo a pessoa mudou algo aqui. */
  async buscar(aqui: () => Plano[]): Promise<Plano[] | null> {
    const antes = this.gravacoes
    const lido = (await (await pedir('dados')).json()) as Lido
    return this.gravacoes !== antes || this.falta(aqui()) ? null : this.usar(lido)
  }
}

export type EstadoDaGuarda = { tipo: 'salvo' | 'salvando' | 'conflito' } | { tipo: 'falhou'; texto: string }

/** Guarda a cada mudança, um pouco depois da última. */
export function useGuardar(guardado: Guardado | null, cofre: Cofre | null, receber: (planos: Plano[]) => void, saiu: () => void) {
  const [estado, setEstado] = useState<EstadoDaGuarda>({ tipo: 'salvo' })
  const agora = useRef(guardado)
  agora.current = guardado
  const ocupado = useRef(false)
  const conflito = useRef(false)

  const falhou = useCallback(
    (e: unknown) => {
      if (e instanceof Erro && e.codigo === 401) return saiu()
      conflito.current = e instanceof Erro && e.codigo === 409
      setEstado(conflito.current ? { tipo: 'conflito' } : { tipo: 'falhou', texto: e instanceof Error ? e.message : String(e) })
    },
    [saiu],
  )

  const salvar = useCallback(async () => {
    const g = agora.current
    if (!g) return
    if (!cofre) {
      try {
        guardarNoNavegador(g)
        setEstado({ tipo: 'salvo' })
      } catch {
        setEstado({ tipo: 'falhou', texto: 'O navegador não tem mais espaço. Salve uma cópia em arquivo, no menu do plano, ou crie uma conta para guardar no servidor.' })
      }
      return
    }
    localStorage.setItem(ABERTA, g.atual)
    if (ocupado.current || conflito.current) return
    ocupado.current = true
    try {
      while (cofre.falta(agora.current!.planos)) {
        setEstado({ tipo: 'salvando' })
        await cofre.gravar(agora.current!.planos)
      }
      setEstado({ tipo: 'salvo' })
    } catch (e) {
      falhou(e)
    } finally {
      ocupado.current = false
    }
  }, [cofre, falhou])

  useEffect(() => {
    const t = setTimeout(salvar, cofre ? 600 : 250)
    return () => clearTimeout(t)
  }, [guardado, cofre, salvar])

  // Sem conexão, tenta de novo sozinho.
  useEffect(() => {
    if (estado.tipo !== 'falhou' || !cofre) return
    const t = setInterval(salvar, 5000)
    return () => clearInterval(t)
  }, [estado, cofre, salvar])

  const recarregar = useCallback(async () => {
    try {
      const planos = await cofre!.ler()
      conflito.current = false
      receber(planos)
      setEstado({ tipo: 'salvo' })
    } catch (e) {
      falhou(e)
    }
  }, [cofre, receber, falhou])

  useEffect(() => {
    const saindo = (e: BeforeUnloadEvent) => {
      if (cofre && agora.current && cofre.falta(agora.current.planos)) e.preventDefault()
    }
    const escondeu = () => {
      if (document.visibilityState === 'hidden') salvar()
      else olhar()
    }
    // Outro gestor pode ter mudado algo: quem não tem nada por salvar recebe sozinho.
    const olhar = async () => {
      const g = agora.current
      if (!cofre || !g || ocupado.current || conflito.current || document.visibilityState === 'hidden' || cofre.falta(g.planos)) return
      try {
        if (!(await cofre.mudouLa()) || ocupado.current) return
        const novos = await cofre.buscar(() => agora.current!.planos)
        if (novos) receber(novos)
      } catch (e) {
        if (e instanceof Erro && e.codigo === 401) saiu()
      }
    }
    addEventListener('beforeunload', saindo)
    addEventListener('pagehide', salvar)
    document.addEventListener('visibilitychange', escondeu)
    const t = setInterval(olhar, 20000)
    return () => {
      removeEventListener('beforeunload', saindo)
      removeEventListener('pagehide', salvar)
      document.removeEventListener('visibilitychange', escondeu)
      clearInterval(t)
    }
  }, [cofre, salvar, receber, saiu])

  return { estado, salvar, recarregar }
}
