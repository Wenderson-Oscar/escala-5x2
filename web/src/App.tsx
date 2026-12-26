import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Evento, api, assinatura, calcular, marcaDe } from './api'
import { type Cofre, type Guardado, useGuardar } from './guarda'
import { historicoDe } from './historico'
import { Icone, Janela, Semana } from './pecas'
import { adotar, anteriorDe, comVirada, doExemplo, emOutroPeriodo, maisPerto, mesmoPeriodo, modeloDaEquipe, mudarNaEquipe, novoId, reaplicar, temCopiaPropria, terminou, travado, vagasVazias } from './plano'
import { Ajuda } from './telas/Ajuda'
import { Contas } from './telas/Contas'
import { CriarConta } from './telas/Entrar'
import { PeriodoDaEscala } from './telas/Periodo'
import { SEM_FILTRO } from './telas/Filtros'
import { MenuDePlanos, SemPlano } from './telas/Planos'
import { Escala, type Visao } from './telas/Escala'
import { Pessoas } from './telas/Pessoas'
import { Ajustes } from './telas/Ajustes'
import { type Periodo, calendario, curta, hoje, modoDe, nomeDoPeriodo, passar, somar, ultimoDia } from './tempo'
import type { CampoDaLei, Conferencia, Diagnostico, Plano, PorDia, Posto, Regras as ValoresDasRegras, Sessao } from './tipos'

const VISOES: Visao[] = ['calendario', 'turnos', 'dia', 'pessoa', 'ano']
/** Abrem por cima da página em que a pessoa está. */
const AJUSTES = 'Turnos e regras'
const POPUPS = { periodo: 'Gerar por mês, quinzena ou semana', turnos: AJUSTES, vagas: AJUSTES, fechados: AJUSTES, regras: AJUSTES, contas: 'Contas e acesso', conta: 'Criar conta' }
type Popup = keyof typeof POPUPS

export interface Lei {
  campos: CampoDaLei[]
  padrao: ValoresDasRegras
}
export interface Andamento {
  id: string
  comeco: number
  faltas: number | null
  primeiras: number | null
  fila: boolean
  /** Quanto tempo, no máximo, o servidor vai procurar. */
  limite: number | null
  /** Um cálculo de vários meses seguidos. */
  lote?: { n: number; total: number; nome: string }
}
interface Recado {
  texto: string
  acao?: string
  fazer?: () => void
}

/** O que está aberto e o caminho de volta. Cada passo guarda como eram os períodos que ele mudou. */
interface Estado extends Guardado {
  antes: Plano[][]
  depois: Plano[][]
  hora: number
}
const semVolta = (g: Guardado): Estado => ({ planos: g.planos, atual: g.atual, antes: [], depois: [], hora: 0 })

/** Letras digitadas em seguida contam como uma mudança só. `hora` 0 nunca se junta com a anterior. */
function comMudanca(e: Estado, id: string, f: (p: Plano) => Plano, hora: number): Estado {
  const planos = mudarNaEquipe(e.planos, id, f)
  if (planos === e.planos) return e
  // O caminho de volta é do período aberto. Mexer em outro o encerra: ele traria de volta o que já mudou.
  if (id !== e.atual) return semVolta({ planos, atual: e.atual })
  const antigos = e.planos.filter((p, i) => planos[i] !== p)
  const ultimo = e.antes.at(-1)
  const junta = ultimo && hora > 0 && e.hora > 0 && hora - e.hora < 800
  const antes = junta ? [...e.antes.slice(0, -1), [...ultimo, ...antigos.filter((p) => !ultimo.some((x) => x.id === p.id))]] : [...e.antes.slice(-49), antigos]
  return { ...e, planos, antes, depois: [], hora }
}

interface Endereco {
  pagina: 'escala' | 'pessoas' | 'ajuda'
  visao: Visao
  popup: Popup | null
  /** A parte de dentro: o passo da ajuda ou a aba do pop-up. */
  parte: string
}

function lerEndereco(antes?: Endereco): Endereco {
  const [onde = '', parte = ''] = location.hash.replace(/^#\/?/, '').split('/')
  const visao = antes?.visao ?? 'calendario'
  if (onde in POPUPS) return { pagina: antes?.pagina === 'pessoas' ? 'pessoas' : 'escala', visao, popup: onde as Popup, parte }
  if (onde === 'pessoas' || onde === 'ajuda') return { pagina: onde, visao, popup: null, parte }
  return { pagina: 'escala', visao: VISOES.find((v) => v === parte) ?? 'calendario', popup: null, parte: '' }
}

interface Props {
  sessao: Sessao
  /** O banco do servidor. Sem ele, tudo fica neste navegador. */
  cofre: Cofre | null
  inicial: Guardado | null
  /** Entrou, saiu ou perdeu a sessão. */
  trocarSessao: () => void
}

export function App({ sessao, cofre, inicial, trocarSessao }: Props) {
  const [guardado, setGuardado] = useState<Estado | null>(() => inicial && semVolta(inicial))
  /** O mesmo que `guardado`, sem esperar a tela: um cálculo de doze meses lê aqui o que acabou de mudar. */
  const agora = useRef(guardado)
  const trocar = useCallback((f: (g: Estado | null) => Estado | null) => {
    agora.current = f(agora.current)
    setGuardado(agora.current)
  }, [])
  const [endereco, setEndereco] = useState(() => lerEndereco())
  const [lei, setLei] = useState<Lei | null>(null)
  const [diagnostico, setDiagnostico] = useState<Diagnostico | null>(null)
  const [conferencia, setConferencia] = useState<Conferencia | null>(null)
  const [andamento, setAndamento] = useState<Andamento | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [recado, setRecado] = useState<Recado | null>(null)
  /** Fica ao trocar de página, de visão e de mês. Não é guardado. */
  const [filtro, setFiltro] = useState(SEM_FILTRO)
  const parado = useRef(false)

  const naGaveta = guardado?.planos.find((p) => p.id === guardado.atual) ?? guardado?.planos[0] ?? null
  /** Os outros períodos da mesma equipe. */
  const daEquipe = useMemo(() => guardado?.planos.filter((p) => p.id !== naGaveta?.id && p.equipe === naGaveta?.equipe) ?? [], [guardado?.planos, naGaveta])
  const plano = useMemo(() => naGaveta && comVirada(naGaveta, daEquipe), [naGaveta, daEquipe])
  const falhou = useCallback((e: unknown) => {
    if (!(e instanceof DOMException && e.name === 'AbortError')) setErro(e instanceof Error ? e.message : String(e))
  }, [])

  const receber = useCallback(
    (planos: Plano[]) => trocar((g) => semVolta({ planos, atual: planos.some((p) => p.id === g?.atual) ? g!.atual : (maisPerto(planos)?.id ?? '') })),
    [trocar],
  )
  const guarda = useGuardar(guardado, cofre, receber, trocarSessao)

  const abrir = useCallback(
    (...novos: Plano[]) => {
      setRecado(null)
      const ids = new Set(novos.map((p) => p.id))
      trocar((g) => semVolta({ planos: [...(g?.planos ?? []).filter((x) => !ids.has(x.id)), ...novos], atual: maisPerto(novos)!.id }))
    },
    [trocar],
  )

  const abrirExemplo = useCallback(
    async (id: string) => {
      const e = await api.exemplo(id)
      const p = doExemplo(e.plano, e.atribuicoes)
      if (p.resultado) p.resultado = { ...p.resultado, em_ordem: e.em_ordem, assinatura: assinatura(p) }
      abrir(p)
    },
    [abrir],
  )

  useEffect(() => {
    api.regras().then(setLei, falhou)
    if (!agora.current) abrirExemplo('loja').catch(falhou)
    const mudou = () => setEndereco(lerEndereco)
    addEventListener('hashchange', mudou)
    return () => removeEventListener('hashchange', mudou)
  }, [abrirExemplo, falhou])

  const travar = useCallback(
    (id: string, sim: boolean) => {
      setRecado(null)
      trocar((g) => {
        const p = g?.planos.find((x) => x.id === id)
        if (!g || !p) return g
        if (sim) return comMudanca(g, id, (p) => ({ ...p, travado: true }), 0)
        if (terminou(p)) return comMudanca(g, id, (p) => ({ ...p, travado: false }), 0)
        // Volta a acompanhar a equipe, que pode ter mudado enquanto ele estava travado.
        const outros = g.planos.filter((x) => x.equipe === p.equipe && !temCopiaPropria(x))
        return comMudanca(g, id, (p) => adotar({ ...p, travado: undefined }, outros.length ? modeloDaEquipe(outros) : p), 0)
      })
    },
    [trocar],
  )

  /** Um mês travado não muda: a tentativa explica por quê e oferece destravar. */
  const barrado = useCallback(() => {
    const p = agora.current?.planos.find((x) => x.id === agora.current!.atual)
    if (!p || !travado(p)) return false
    setRecado({ texto: `${nomeDoPeriodo(p)} está ${p.mensal ? 'travado' : 'travada'}. Nada foi mudado.`, acao: 'Destravar', fazer: () => travar(p.id, false) })
    return true
  }, [travar])

  // Qualquer mudança nova encerra o aviso anterior: o "Desfazer" dele voltaria outra coisa.
  const mudar = useCallback(
    (f: (p: Plano) => Plano) => {
      if (barrado()) return
      const hora = Date.now()
      setRecado(null)
      trocar((g) => g && comMudanca(g, g.atual, f, hora))
    },
    [barrado, trocar],
  )

  const andar = useCallback(
    (de: 'antes' | 'depois', para: 'antes' | 'depois') => {
      setRecado(null)
      trocar((g) => {
        const passo = g?.[de].at(-1)
        if (!g || !passo) return g
        const volta = new Map(passo.map((p) => [p.id, p]))
        const saem = g.planos.filter((p) => volta.has(p.id))
        return { ...g, planos: g.planos.map((p) => volta.get(p.id) ?? p), [de]: g[de].slice(0, -1), [para]: [...g[para], saem], hora: 0 }
      })
    },
    [trocar],
  )
  const desfazer = useCallback(() => andar('antes', 'depois'), [andar])
  const refazer = useCallback(() => andar('depois', 'antes'), [andar])

  /** Para o que apaga: faz na hora e oferece a volta. */
  const mudarComVolta = useCallback(
    (texto: string, f: (p: Plano) => Plano) => {
      if (barrado()) return
      trocar((g) => g && comMudanca(g, g.atual, f, 0))
      setRecado({ texto, acao: 'Desfazer', fazer: desfazer })
    },
    [barrado, desfazer, trocar],
  )

  // Num campo de texto, Ctrl+Z é do campo. Numa ficha aberta, nada atrás dela muda.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const letra = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || (letra !== 'z' && letra !== 'y')) return
      if ((e.target as Element).closest?.('input:not([type=checkbox], [type=radio])') || document.querySelector('dialog[open]:not(.ajustes)')) return
      e.preventDefault()
      if (letra === 'y' || e.shiftKey) refazer()
      else desfazer()
    }
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  }, [desfazer, refazer])

  useEffect(() => {
    if (!recado) return
    const t = setTimeout(() => setRecado(null), 8000)
    return () => clearTimeout(t)
  }, [recado])

  const marca = useMemo(() => (plano ? marcaDe(plano) : ''), [plano])
  const atribuicoes = plano?.resultado?.atribuicoes

  useEffect(() => setConferencia(null), [plano?.id])

  // A regra mora no servidor: a tela só mostra o que ele conferiu.
  useEffect(() => {
    if (!plano) return
    const c = new AbortController()
    const t = setTimeout(() => {
      const partes = [api.diagnostico(plano, c.signal).then(setDiagnostico)]
      if (atribuicoes) partes.push(api.conferir(plano, atribuicoes, c.signal).then(setConferencia))
      else setConferencia(null)
      Promise.all(partes).then(() => setErro(null), falhou)
    }, 150)
    return () => {
      clearTimeout(t)
      c.abort()
    }
    // `marca` resume tudo no plano que muda a resposta.
    // eslint-disable-next-line
  }, [plano?.id, marca, atribuicoes, falhou])

  const vagas = Object.values(diagnostico?.capacidade ?? {}).reduce((n, c) => n + c.postos, 0)
  const falta = !plano?.pessoas.length ? 'Falta a equipe' : !plano.turnos.length ? 'Faltam os turnos' : !vagas ? 'Faltam as vagas' : null

  function periodoCom(dia: string) {
    // Do mesmo tamanho: quem anda de semana em semana não cai num mês.
    const p = daEquipe.find((x) => x.resultado && plano && modoDe(x) === modoDe(plano) && calendario(x).includes(dia))
    return p ? { nome: nomeDoPeriodo(p), abrir: () => irPara(p) } : null
  }

  function irPara(novo: Periodo, calcularJa = false, manter = true) {
    if (!plano) return
    const mesmo = mesmoPeriodo(novo, plano)
    const pronto = mesmo ? undefined : daEquipe.find((p) => mesmoPeriodo(p, novo))
    if (endereco.visao === 'ano' || endereco.pagina !== 'escala') location.hash = '/escala/calendario'
    else location.hash = `/escala/${endereco.visao}`
    if (pronto) {
      escolher(pronto.id)
      if (pronto.resultado || !calcularJa || falta) return
    }
    let alvo = pronto?.id ?? plano.id
    if (!mesmo && !pronto) {
      const outro = emOutroPeriodo(modeloDaEquipe([plano, ...daEquipe]), [plano, ...daEquipe], novo)
      // Sem escala ainda, não há o que guardar: o próprio plano muda de período.
      if (!plano.resultado && !travado(plano)) mudar(() => ({ ...outro, id: plano.id }))
      else {
        abrir(outro)
        alvo = outro.id
      }
    }
    if (calcularJa && !falta) gerar(alvo, manter)
  }

  function escolher(id: string) {
    setRecado(null)
    trocar((g) => g && semVolta({ ...g, atual: id }))
  }

  /** Tira planos ou períodos inteiros, e oferece a volta. No servidor, o que volta entra como novo. */
  function apagar(ids: string[], texto: string) {
    if (andamento) return setRecado({ texto: 'Espere o cálculo terminar para apagar.' })
    const { planos, atual } = agora.current!
    const saem = planos.filter((p) => ids.includes(p.id))
    const ficam = planos.filter((p) => !ids.includes(p.id))
    const irmaos = ficam.filter((p) => p.equipe === saem[0]?.equipe)
    const abrir = ficam.some((p) => p.id === atual) ? atual : (maisPerto(irmaos.length ? irmaos : ficam)?.id ?? '')
    trocar(() => semVolta({ planos: ficam, atual: abrir }))
    setRecado({ texto, acao: 'Desfazer', fazer: () => trocar((g) => g && semVolta({ planos: [...g.planos, ...saem], atual })) })
  }

  /** Só a escala de um período. A equipe fica, mesmo que este seja o único período dela. */
  function apagarEscala(id: string) {
    const { planos } = agora.current!
    const p = planos.find((x) => x.id === id)
    if (!p) return
    if (andamento) return setRecado({ texto: 'Espere o cálculo terminar para apagar.' })
    const texto = `${nomeDoPeriodo(p)}: escala apagada`
    if (planos.some((x) => x.equipe === p.equipe && x.id !== id)) return apagar([id], texto)
    trocar((g) => g && comMudanca(g, id, (x) => ({ ...x, resultado: null, travado: undefined, publicado: undefined }), 0))
    setRecado({ texto, acao: 'Desfazer', fazer: desfazer })
  }

  /** Calcula um período e guarda o resultado. Devolve como ficou. De `segurar` em diante, a escala que já existe só muda se precisar. */
  async function calcularUm(alvo: string, sinal: AbortSignal, manter: boolean, lote?: Andamento['lote'], segurar?: string) {
    const planos = agora.current!.planos
    const cru = planos.find((p) => p.id === alvo)!
    const irmaos = planos.filter((p) => p.equipe === cru.equipe && p.id !== alvo)
    const p = comVirada(cru, irmaos)
    // O que já aconteceu não muda: num mês já começado, só entram na conta os dias de amanhã em diante.
    const desde = manter && jaComecou(p) ? primeiroQueMuda(p) : undefined
    const enviado = {
      ...p,
      ...(desde && { anterior: anteriorDe([p, ...irmaos], p, desde) }),
      ...(segurar && { resultado: { ...p.resultado!, ajustes: comoPedidos(p, segurar) } }),
    }
    const extra = { historico: historicoDe([p, ...irmaos], p.pessoas, desde ?? p.inicio), ...(desde && { desde }) }
    const id = novoId() + novoId()
    const base = { id, comeco: Date.now(), faltas: null, primeiras: null, fila: false, limite: null, lote }
    setAndamento(base)
    for await (const e of calcular(id, enviado, extra, !!lote && lote.total > 1, sinal) as AsyncGenerator<Evento>) {
      if (e.tipo === 'erro') throw new Error(e.erro)
      if (e.tipo === 'fila') setAndamento((a) => a && { ...a, fila: true })
      if (e.tipo === 'comeco') setAndamento((a) => a && { ...a, fila: false, limite: e.limite })
      if (e.tipo === 'progresso') setAndamento((a) => a && { ...a, fila: false, faltas: e.faltas, primeiras: a.primeiras ?? e.faltas })
      if (e.tipo === 'resultado') {
        const resultado = {
          atribuicoes: desde ? juntar(p.resultado!.atribuicoes, e.atribuicoes, desde) : e.atribuicoes,
          ajustes: p.resultado?.ajustes ?? {},
          em_ordem: e.em_ordem,
          assinatura: assinatura(p),
        }
        // A conferência que está na tela é da escala anterior.
        if (agora.current?.atual === alvo) setConferencia(null)
        // Quem saiu da equipe enquanto o cálculo rodava não volta com ele.
        trocar((g) => g && comMudanca(g, alvo, (x) => reaplicar(adotar({ ...x, pessoas: p.pessoas, resultado }, x), p, x), 0))
        return { desde, emOrdem: desde ? 0 : e.em_ordem.vazios, vazias: vagasVazias({ ...p, resultado }) }
      }
    }
    throw new Error('O cálculo parou antes do fim. Tente de novo.')
  }

  async function gerar(alvo: string, manter = true) {
    setErro(null)
    setRecado(null)
    if (barrado()) return
    if (endereco.visao === 'ano' || endereco.pagina !== 'escala' || endereco.popup) location.hash = `/escala/${endereco.visao === 'ano' ? 'calendario' : endereco.visao}`
    try {
      const { desde, emOrdem, vazias } = await calcularUm(alvo, new AbortController().signal, manter)
      setRecado({ texto: comoFicou(vazias, emOrdem) + (desde ? ` Os dias até ${curta(somar(desde, -1))} ficaram como estavam.` : '') })
    } catch (e) {
      falhou(e)
    } finally {
      setAndamento(null)
    }
  }

  /** Um mês depois do outro: cada um conta com o fim do anterior e com o que cada pessoa já fez no ano. */
  async function gerarVarios(periodos: Periodo[]) {
    if (!plano) return
    const { equipe } = plano
    const sinal = new AbortController().signal
    const deles = () => agora.current!.planos.filter((p) => p.equipe === equipe)
    parado.current = false
    setErro(null)
    setRecado(null)
    const feitos: string[] = []
    let vazias = 0
    let criado: string | null = null
    try {
      for (const [i, periodo] of periodos.entries()) {
        if (parado.current) break
        const lote = { n: i + 1, total: periodos.length, nome: nomeDoPeriodo(periodo) }
        let p = deles().find((x) => mesmoPeriodo(x, periodo))
        let segurar: string | undefined
        if (p && travado(p)) continue
        if (p?.resultado && p.resultado.assinatura === assinatura(p)) {
          // Está em dia, mas o fim do mês anterior pode ter mudado agora.
          if (!feitos.length) continue
          const agoraEle = comVirada(p, deles().filter((x) => x !== p))
          if (!(await api.conferir(agoraEle, agoraEle.resultado!.atribuicoes)).violacoes.length) continue
          // Só o começo do mês precisa se acertar. O resto fica, e a mudança não corre o ano todo.
          segurar = somar(p.inicio, 10)
        }
        if (!p) {
          const novo = emOutroPeriodo(modeloDaEquipe(deles()), deles(), periodo)
          trocar((g) => g && semVolta({ ...g, planos: [...g.planos, novo] }))
          p = novo
          criado = novo.id
        }
        vazias += (await calcularUm(p.id, sinal, true, lote, segurar)).vazias
        criado = null
        feitos.push(nomeDoPeriodo(periodo))
      }
      const quantos = feitos.length === 1 ? `${feitos[0]} ficou pronto` : `${feitos.length} meses ficaram prontos`
      setRecado({
        texto: !feitos.length
          ? 'Nada para calcular: tudo já estava em dia.'
          : `${quantos}${vazias ? `, com ${vazias} ${vazias > 1 ? 'vagas' : 'vaga'} sem ninguém` : ', com todas as vagas cobertas'}.${parado.current ? ' O resto ficou para depois.' : ''}`,
      })
    } catch (e) {
      // Um mês criado e não calculado não fica para trás.
      if (criado) trocar((g) => g && semVolta({ ...g, planos: g.planos.filter((p) => p.id !== criado) }))
      falhou(e)
    } finally {
      setAndamento(null)
    }
  }

  if (!guardado) return <div className="abrindo">{erro ? <p role="alert">{erro}</p> : <Semana dias={Array(7).fill(null)} rotulo="Abrindo" />}</div>

  const { pagina, visao } = endereco
  const popup = (endereco.popup === 'contas' && !sessao.eu) || (endereco.popup === 'conta' && sessao.eu) ? null : endereco.popup
  const marcaDoPrograma = (
    <a className="marca" href="#/escala">
      <Semana dias={['marca', 'marca', 'marca', 'marca', 'marca', null, null]} />
      <b>Escala 5x2</b>
    </a>
  )
  const acesso = sessao.eu ? (
    <a href="#/contas" aria-haspopup="dialog" title="Contas e acesso">
      {sessao.eu.nome.split(' ')[0]}
    </a>
  ) : (
    sessao.contas && (
      <a href="#/conta" aria-haspopup="dialog">
        Criar conta
      </a>
    )
  )
  const faixas = (
    <>
      {erro && (
        <div className="faixa critica" role="alert">
          <Icone nome="alerta" /> <span>{erro}</span>
          <button onClick={() => setErro(null)}>Fechar</button>
        </div>
      )}
      {guarda.estado.tipo === 'conflito' && (
        <div className="faixa critica" role="alert">
          <Icone nome="alerta" /> <span>Outra pessoa mudou esta equipe enquanto você editava. A sua última mudança não foi salva.</span>
          <button onClick={guarda.recarregar}>Ver como ficou</button>
        </div>
      )}
      {guarda.estado.tipo === 'falhou' && (
        <div className="faixa critica" role="alert">
          <Icone nome="alerta" /> <span>Ainda não foi salvo. {guarda.estado.texto}</span>
          <button onClick={guarda.salvar}>Tentar de novo</button>
        </div>
      )}
    </>
  )
  const aviso = (
    <div className="recado" role="status">
      {recado && (
        <p>
          {recado.texto}
          {recado.fazer && (
            <button
              onClick={() => {
                recado.fazer!()
                setRecado(null)
              }}
            >
              {recado.acao}
            </button>
          )}
        </p>
      )}
    </div>
  )
  const telaDeContas = <Contas sessao={sessao} plano={plano} planos={guardado.planos} parte={endereco.parte} salvar={guarda.salvar} trocarSessao={trocarSessao} />

  // Conta nova, ou quem apagou tudo: nada na tela que a pessoa não tenha criado.
  if (!plano)
    return (
      <div className="app">
        <header className="topo">
          {marcaDoPrograma}
          <nav aria-label="Partes do programa">
            <a href="#/escala" aria-current={pagina === 'ajuda' ? undefined : 'page'}>
              Planos
            </a>
            <a href="#/ajuda" aria-current={pagina === 'ajuda' ? 'page' : undefined}>
              Como usar
            </a>
            {acesso}
          </nav>
        </header>
        <main>
          {faixas}
          {pagina === 'ajuda' ? <Ajuda passo={endereco.parte} sessao={sessao} /> : <SemPlano noServidor={!!cofre} abrir={abrir} abrirExemplo={abrirExemplo} falhou={falhou} />}
        </main>
        {popup === 'contas' || popup === 'conta' ? (
          <Janela key={popup} classe={popup === 'conta' ? '' : 'ajustes p-ajustes'} titulo={POPUPS[popup]} fechar={() => (location.hash = '#/escala')}>
            {popup === 'contas' ? telaDeContas : <CriarConta planos={[]} pronto={trocarSessao} />}
          </Janela>
        ) : (
          aviso
        )}
      </div>
    )

  const preso = travado(plano)
  const aqui = pagina === 'escala' ? `#/escala/${visao}` : `#/${pagina}`
  const alerta = (onde: string) =>
    diagnostico?.avisos.some((a) => a.grave && a.onde === onde) && (
      <span className="alerta-aba" role="img" aria-label="Há um problema aqui">
        <Icone nome="alerta" />
      </span>
    )
  const velha = !!plano.resultado && !preso && plano.resultado.assinatura !== assinatura(plano)
  const pedeCalculo = !falta && !preso && (velha || !plano.resultado)
  const botaoGerar = (
    <button className={pedeCalculo ? 'principal gerar' : 'gerar'} disabled={!!andamento || !!falta || preso} onClick={() => gerar(plano.id)}>
      {andamento ? 'Calculando…' : preso ? 'Travada' : (falta ?? (plano.resultado ? 'Gerar de novo' : 'Gerar escala'))}
    </button>
  )
  const dados = { plano, diagnostico, mudar, mudarComVolta }
  const conteudo =
    popup === 'periodo' ? (
      <PeriodoDaEscala
        atual={plano}
        inicial={endereco.parte === 'proximo' ? passar(plano, 1) : plano}
        temEscala={!!plano.resultado}
        falta={falta}
        ocupado={!!andamento}
        existe={(p) => (mesmoPeriodo(p, plano) ? [plano] : daEquipe).some((x) => x.resultado && mesmoPeriodo(x, p))}
        comecou={jaComecou(plano)}
        preso={preso}
        usar={(p, manter) => irPara(p, true, manter)}
        ano={() => (location.hash = '/escala/ano')}
        fechar={() => (location.hash = aqui)}
      />
    ) : popup === 'contas' ? (
      telaDeContas
    ) : popup === 'conta' ? (
      <CriarConta planos={guardado.planos} pronto={trocarSessao} />
    ) : (
      <Ajustes {...dados} lei={lei} onde={[popup, endereco.parte].filter(Boolean).join('/')} />
    )

  return (
    <div className="app">
      <header className="topo">
        {marcaDoPrograma}
        <MenuDePlanos
          planos={guardado.planos}
          atual={plano}
          abrir={abrir}
          noServidor={!!cofre}
          escolher={escolher}
          mudar={mudar}
          travar={travar}
          apagar={apagar}
          apagarEscala={apagarEscala}
          abrirExemplo={abrirExemplo}
          irPara={irPara}
          falhou={falhou}
        />
        <nav aria-label="Partes do plano">
          <a href={`#/escala/${visao}`} aria-current={pagina === 'escala' ? 'page' : undefined}>
            Escala
          </a>
          <a href="#/pessoas" aria-current={pagina === 'pessoas' ? 'page' : undefined}>
            Pessoas <span className="conta">{plano.pessoas.length}</span>
            {alerta('pessoas')}
          </a>
          <a href="#/turnos" aria-haspopup="dialog">
            {AJUSTES}
            {alerta('turnos')}
          </a>
          <a href="#/ajuda" aria-current={pagina === 'ajuda' ? 'page' : undefined}>
            Como usar
          </a>
          {acesso}
        </nav>
        {botaoGerar}
      </header>

      <main>
        {faixas}
        {temCopiaPropria(plano) && pagina !== 'ajuda' && !(pagina === 'escala' && visao === 'ano') && (
          <div className="faixa">
            <Icone nome="cadeado" />
            <span>
              {pagina === 'pessoas'
                ? `Esta é a equipe como ela era em ${nomeDoPeriodo(plano)}. O que mudar aqui vale só para esse período.`
                : `${maiuscula(nomeDoPeriodo(plano))} ${terminou(plano) ? 'já terminou' : 'está travado'}${preso ? ' e não muda mais' : ', e está aberto para correção'}.`}
            </span>
            {pagina === 'pessoas' && daEquipe.some((p) => !temCopiaPropria(p)) && <button onClick={() => escolher(modeloDaEquipe([plano, ...daEquipe]).id)}>Ver a equipe de agora</button>}
            <button onClick={() => travar(plano.id, !preso)}>{preso ? 'Destravar' : 'Travar de novo'}</button>
          </div>
        )}
        {pagina === 'escala' && (
          <Escala
            plano={plano}
            visao={visao}
            conferencia={conferencia}
            andamento={andamento}
            trabalho={diagnostico?.turnos}
            filtro={filtro}
            filtrar={setFiltro}
            periodoCom={periodoCom}
            velha={velha}
            barrado={barrado}
            daEquipe={daEquipe}
            contas={!!cofre}
            escolher={escolher}
            publicar={(ids, sim) => {
              setRecado(null)
              trocar((g) => g && semVolta({ ...g, planos: g.planos.map((p) => (ids.includes(p.id) ? { ...p, publicado: sim } : p)) }))
            }}
            travar={travar}
            apagarEscala={apagarEscala}
            gerarVarios={gerarVarios}
            mudar={mudar}
            desfazer={guardado!.antes.length ? desfazer : undefined}
            refazer={guardado!.depois.length ? refazer : undefined}
            gerar={() => gerar(plano.id)}
            falta={falta}
            parar={() => {
              parado.current = true
              if (andamento) api.parar(andamento.id).catch(falhou)
            }}
            falhou={falhou}
          />
        )}
        {pagina === 'pessoas' && <Pessoas {...dados} />}
        {pagina === 'ajuda' && <Ajuda passo={endereco.parte} sessao={sessao} />}
      </main>

      {popup ? (
        <Janela key={popup === 'periodo' ? 'periodo' + endereco.parte : POPUPS[popup]} classe={popup === 'conta' ? '' : `ajustes ${popup === 'periodo' ? 'p-periodo' : 'p-ajustes'}`} titulo={POPUPS[popup]} fechar={() => (location.hash = aqui)}>
          {conteudo}
          {POPUPS[popup] === AJUSTES && (
            <footer>
              <span className="fraco">{daEquipe.length && !temCopiaPropria(plano) ? 'Fica salvo na hora e vale para todos os meses que ainda não terminaram.' : 'Tudo fica salvo na hora.'}</span>
              <button onClick={() => (location.hash = aqui)}>Fechar</button>
              {pedeCalculo && botaoGerar}
            </footer>
          )}
          {popup !== 'conta' && popup !== 'contas' && aviso}
        </Janela>
      ) : (
        aviso
      )}
    </div>
  )
}

const maiuscula = (s: string) => s[0]!.toUpperCase() + s.slice(1)

const jaComecou = (p: Plano) => !!p.resultado && !p.exemplo && p.inicio <= hoje() && !terminou(p)
const primeiroQueMuda = (p: Plano) => [somar(hoje(), 1), ultimoDia(p)].toSorted()[0]!

/** A escala de `de` em diante como se tivesse sido pedida à mão: o cálculo só a muda se uma regra obrigar. */
function comoPedidos(p: Plano, de: string): PorDia<Posto | null> {
  const { atribuicoes, ajustes } = p.resultado!
  const dias = calendario(p).filter((d) => d >= de)
  return Object.fromEntries(p.pessoas.map((x) => [x.id, { ...Object.fromEntries(dias.map((d) => [d, atribuicoes[x.id]?.[d] ?? null])), ...ajustes[x.id] }]))
}

/** Os dias antes de `desde` como estavam, e o resto como foi calculado agora. */
function juntar(antes: PorDia<Posto>, novo: PorDia<Posto>, desde: string): PorDia<Posto> {
  const juntos: PorDia<Posto> = {}
  for (const id of new Set([...Object.keys(antes), ...Object.keys(novo)]))
    juntos[id] = { ...Object.fromEntries(Object.entries(antes[id] ?? {}).filter(([d]) => d < desde)), ...novo[id] }
  return juntos
}

function comoFicou(faltas: number, emOrdem: number) {
  if (faltas) return `Escala pronta. ${faltas > 1 ? `${faltas} vagas ficaram` : '1 vaga ficou'} sem ninguém.`
  const comparacao = emOrdem ? ` Preenchendo em ordem, como na planilha, ${emOrdem > 1 ? `${emOrdem} ficariam vazias` : '1 ficaria vazia'}.` : ''
  return `Escala pronta, com todas as vagas cobertas.${comparacao}`
}
