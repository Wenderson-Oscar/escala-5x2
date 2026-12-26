import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Andamento } from '../App'
import { api, baixar } from '../api'
import { Balao, Icone, Janela, corDoTurno } from '../pecas'
import { ajustar, quantosAjustes, soltarAjuste, travado } from '../plano'
import { type Periodo, NOME_DO_MODO, calendario, curta, duracao, modoDe, nomeDoPeriodo, porExtenso, segundaDe, semanasDe, somar } from '../tempo'
import type { Conferencia, Pessoa, Plano, Posto, Turno } from '../tipos'
import { Ano } from './Ano'
import { Calendario } from './Calendario'
import { type Filtro, Filtros, SEM_FILTRO, filtrando, filtroValido, passaNoFiltro, resumoDoFiltro } from './Filtros'
import { LinhaDoDia } from './LinhaDoDia'
import { PorPessoa } from './PorPessoa'
import { PorTurno } from './PorTurno'

export type Visao = 'calendario' | 'turnos' | 'dia' | 'pessoa' | 'ano'
const VISOES: Record<Visao, string> = { calendario: 'Calendário', turnos: 'Por turno', dia: 'Linha do dia', pessoa: 'Por pessoa', ano: 'Ano' }

/** O que as quatro visões do período recebem. Todas mostram a mesma escala. */
export interface PropsDaVisao {
  plano: Plano
  /** Só os dias e as pessoas que o filtro deixa. */
  dias: string[]
  turnos: Map<string, Turno>
  pessoas: Pessoa[]
  /** As pessoas marcadas no filtro. Vazio é a equipe toda. */
  escolhidas: Set<string>
  funcao: string
  /** Horas da pessoa nos dias que estão na tela. */
  horas: (pessoa: string) => string
  minutos: (pessoa: string, dias: (string | null)[]) => number
  conferencia: Conferencia | null
  /** Abre as trocas possíveis de uma pessoa num dia. */
  trocar: (ancora: HTMLElement, pessoa: string, dia: string) => void
  /** Abre quem pode ocupar uma vaga. */
  cobrir: (ancora: HTMLElement, dia: string, posto: Posto) => void
  dia: string
  escolherDia: (dia: string) => void
  pessoa: string | null
  escolherPessoa: (id: string) => void
}

interface Props {
  plano: Plano
  visao: Visao
  conferencia: Conferencia | null
  andamento: Andamento | null
  /** Minutos trabalhados em cada turno, contados pelo servidor. */
  trabalho: Record<string, { trabalho: number }> | undefined
  filtro: Filtro
  filtrar: (f: Filtro) => void
  /** Abre o período da mesma equipe que contém o dia, se já foi gerado. */
  periodoCom: (dia: string) => { nome: string; abrir: () => void } | null
  velha: boolean
  /** Diz por que nada muda num mês travado. Falso quando pode mudar. */
  barrado: () => boolean
  /** Os outros períodos da mesma equipe. */
  daEquipe: Plano[]
  /** Há contas: dá para publicar. */
  contas: boolean
  escolher: (id: string) => void
  publicar: (ids: string[], sim: boolean) => void
  travar: (id: string, sim: boolean) => void
  apagarEscala: (id: string) => void
  gerarVarios: (periodos: Periodo[]) => void
  falta: string | null
  mudar: (f: (p: Plano) => Plano) => void
  /** Ausentes quando não há o que voltar. */
  desfazer?: () => void
  refazer?: () => void
  gerar: () => void
  parar: () => void
  falhou: (e: unknown) => void
}

type Aberto = { ancora: HTMLElement; dia: string } & ({ pessoa: string } | { posto: Posto })

export function Escala({ plano, visao, conferencia, andamento, trabalho, filtro: pedido, filtrar, periodoCom, velha, barrado, daEquipe, contas, escolher, publicar, travar, apagarEscala, gerarVarios, falta, mudar, desfazer, refazer, gerar, parar, falhou }: Props) {
  const [aberto, setAberto] = useState<Aberto | null>(null)
  const [verProblemas, setVerProblemas] = useState(false)
  const todosOsDias = useMemo(
    () => calendario({ inicio: plano.inicio, semanas: plano.semanas, mensal: plano.mensal }),
    [plano.inicio, plano.semanas, plano.mensal],
  )
  const semanas = useMemo(() => semanasDe(todosOsDias), [todosOsDias])
  const filtro = useMemo(() => filtroValido(pedido, plano, semanas), [pedido, plano, semanas])
  const dias = useMemo(() => todosOsDias.filter((d) => passaNoFiltro(filtro, d)), [todosOsDias, filtro])
  const [diaEscolhido, setDia] = useState('')
  const [pessoaEscolhida, setPessoa] = useState<string | null>(null)
  const turnos = useMemo(() => new Map(plano.turnos.map((t) => [t.id, t])), [plano.turnos])
  const { funcao } = filtro
  const escolhidas = useMemo(() => new Set(filtro.pessoas), [filtro.pessoas])
  const pessoas = useMemo(
    () => plano.pessoas.filter((p) => (!funcao || p.funcoes.includes(funcao)) && (!escolhidas.size || escolhidas.has(p.id))),
    [plano.pessoas, funcao, escolhidas],
  )
  const atribuicoes = plano.resultado?.atribuicoes
  const minutos = useCallback(
    (id: string, dias: (string | null)[]) => dias.reduce((n, d) => n + (trabalho?.[(d && atribuicoes?.[id]?.[d]?.turno) || '']?.trabalho ?? 0), 0),
    [trabalho, atribuicoes],
  )

  const modo = modoDe(plano)
  const nomeDoModo = modo ? NOME_DO_MODO[modo] : `${plano.semanas} semanas`

  const preso = travado(plano)
  const comFiltro = filtrando(filtro)
  const ferramentas = (
    <div className="ferramentas">
      {visao !== 'ano' && (
        <a className="do-periodo" href="#/periodo" aria-haspopup="dialog" title="Gerar por mês, quinzena ou semana">
          <b>{nomeDoModo}</b> <span>{plano.mensal ? nomeDoPeriodo(plano) : `${curta(todosOsDias[0]!)} a ${curta(todosOsDias.at(-1)!)}`}</span>
          <Icone nome="baixo" />
        </a>
      )}
      <div className="visoes" role="group" aria-label="Visão">
        {(Object.keys(VISOES) as Visao[]).map((v) => (
          <a key={v} href={`#/escala/${v}`} aria-current={visao === v ? 'true' : undefined}>
            {VISOES[v]}
          </a>
        ))}
      </div>
      <div className="botoes">
        <button className="so-icone" aria-label="Desfazer" title="Desfazer (Ctrl+Z)" disabled={!desfazer} onClick={desfazer}>
          <Icone nome="desfazer" />
        </button>
        <button className="so-icone" aria-label="Refazer" title="Refazer (Ctrl+Shift+Z)" disabled={!refazer} onClick={refazer}>
          <Icone nome="refazer" />
        </button>
      </div>
      <div className="botoes saidas">
        {contas && visao !== 'ano' && (
          <button
            className={plano.publicado ? 'publicada' : ''}
            aria-pressed={!!plano.publicado}
            title={plano.publicado ? 'Cada pessoa já vê a própria escala. Clique para tirar' : 'Cada pessoa passa a ver a própria escala'}
            onClick={() => publicar([plano.id], !plano.publicado)}
          >
            <Icone nome={plano.publicado ? 'certo' : 'enviar'} /> <span>{plano.publicado ? 'Publicada' : 'Publicar'}</span>
          </button>
        )}
        {visao !== 'ano' && (
          <button aria-label="Baixar CSV" title="Baixar CSV da escala inteira" onClick={() => api.exportar(plano, plano.resultado!.atribuicoes).then((b) => baixar(b, `${plano.nome}.csv`), falhou)}>
            <Icone nome="baixar" /> <span>Baixar CSV</span>
          </button>
        )}
        <button aria-label="Imprimir" title="Imprimir o que está na tela" onClick={() => print()}>
          <Icone nome="imprimir" /> <span>Imprimir</span>
        </button>
      </div>
    </div>
  )

  if (visao === 'ano')
    return (
      <div className="tela">
        {ferramentas}
        <Ano
          plano={plano}
          daEquipe={daEquipe}
          escolhidas={escolhidas}
          funcao={funcao}
          limparFiltro={escolhidas.size || funcao ? () => filtrar(SEM_FILTRO) : undefined}
          contas={contas}
          ocupado={!!andamento}
          falta={falta}
          escolher={(id) => {
            escolher(id)
            location.hash = '/escala/calendario'
          }}
          escolherPessoa={(id) => {
            if (!plano.resultado || !plano.pessoas.some((p) => p.id === id)) return
            setPessoa(id)
            location.hash = '/escala/pessoa'
          }}
          gerarVarios={gerarVarios}
          publicar={publicar}
          travar={travar}
          apagarEscala={apagarEscala}
        />
        <div className="situacao">
          {andamento ? (
            <Calculando andamento={andamento} parar={parar} />
          ) : (
            <span>O cálculo olha os doze meses anteriores para dividir domingos, noites e feriados por igual. Clique num mês para {contas ? 'abrir, travar, publicar ou apagar' : 'abrir, travar ou apagar'}.</span>
          )}
        </div>
      </div>
    )
  if (andamento && !plano.resultado)
    return (
      <section className="vazio">
        <Calculando andamento={andamento} parar={parar} />
      </section>
    )
  if (!plano.resultado)
    return (
      <section className="vazio">
        <h2>{falta ? 'Faltam dados para montar a escala' : 'Tudo pronto para montar a escala'}</h2>
        <p className="fraco">
          {nomeDoModo}, {nomeDoPeriodo(plano)}. <a href="#/periodo">Mudar o período</a>
        </p>
        <ol className="passos">
          <li className={plano.pessoas.length ? 'feito' : ''}>
            <a href="#/pessoas">Diga quem é a equipe</a>
          </li>
          <li className={falta ? '' : 'feito'}>
            <a href="#/turnos">Acerte os turnos</a> e <a href="#/vagas">quantas pessoas cada um pede</a>
          </li>
          <li>
            <a href="#/regras">Confira as regras</a>. Elas já vêm com o padrão da lei
          </li>
        </ol>
        {!falta && (
          <button className="principal" onClick={gerar}>
            Gerar escala
          </button>
        )}
      </section>
    )

  const props: PropsDaVisao = {
    plano,
    dias,
    turnos,
    pessoas,
    escolhidas,
    funcao,
    horas: (id) => (trabalho ? duracao(minutos(id, dias)) : ''),
    minutos,
    conferencia,
    trocar: (ancora, pessoa, dia) => barrado() || setAberto({ ancora, pessoa, dia }),
    cobrir: (ancora, dia, posto) => barrado() || setAberto({ ancora, dia, posto }),
    dia: dias.includes(diaEscolhido) ? diaEscolhido : (dias[0] ?? ''),
    escolherDia: (d) => {
      setDia(d)
      location.hash = '/escala/dia'
    },
    pessoa: pessoaEscolhida,
    escolherPessoa: (id) => {
      setPessoa(id)
      if (!pessoas.some((p) => p.id === id)) filtrar({ ...filtro, pessoas: [], funcao: '' })
      location.hash = '/escala/pessoa'
    },
  }

  /** A semana ao lado; do mês todo, a seta entra na 1ª. Na ponta, o período ao lado, já na semana que continua. */
  const aoLado = (passo: 1 | -1) => {
    const aqui = semanas.length > 1 ? semanas.findIndex((s) => s.segunda === filtro.semana) : 0
    const vizinha = semanas[aqui + passo]
    if (vizinha) return { nome: `${vizinha.nome}, ${vizinha.datas}`, ir: () => filtrar({ ...filtro, semana: vizinha.segunda }) }
    const dia = passo > 0 ? somar(todosOsDias.at(-1)!, 1) : somar(todosOsDias[0]!, -1)
    const periodo = periodoCom(dia)
    if (periodo)
      return {
        nome: `Abrir ${periodo.nome}`,
        ir: () => {
          if (filtro.semana) filtrar({ ...filtro, semana: segundaDe(dia) })
          periodo.abrir()
        },
      }
    return passo > 0 ? { nome: 'Gerar o próximo período', ir: () => (location.hash = '/periodo/proximo') } : null
  }
  const r = conferencia?.resumo
  const problemas = conferencia?.violacoes.length ?? 0
  const ajustes = quantosAjustes(plano)

  return (
    <>
      <div className="tela">
        {ferramentas}

        <Filtros plano={plano} semanas={semanas} filtro={filtro} filtrar={filtrar} antes={aoLado(-1)} depois={aoLado(1)} />
        {comFiltro && <p className="so-papel filtro-no-papel">{resumoDoFiltro(filtro, plano, semanas)}</p>}

        <div className="corpo">
          {!dias.length || !pessoas.length ? (
            <div className="nada">
              <p>{dias.length ? 'Nenhuma pessoa passa neste filtro.' : 'Este período não tem nenhum dia assim nesta semana.'}</p>
              <button onClick={() => filtrar(SEM_FILTRO)}>Limpar o filtro</button>
            </div>
          ) : (
            <>
              {visao === 'calendario' && <Calendario {...props} />}
              {visao === 'turnos' && <PorTurno {...props} />}
              {visao === 'dia' && <LinhaDoDia {...props} />}
              {visao === 'pessoa' && <PorPessoa {...props} semanas={semanas} />}
            </>
          )}
        </div>

        <div className="situacao">
          {andamento ? (
            <Calculando andamento={andamento} parar={parar} />
          ) : (
            <>
              {preso && (
                <span>
                  <Icone nome="cadeado" /> Travada
                </span>
              )}
              {velha && (
                <span className="velha">
                  <Icone nome="alerta" /> Algo mudou depois de gerar
                </span>
              )}
              <a href="#/escala/turnos" className={r?.vazios ? 'critica' : r ? 'boa' : ''} onClick={() => comFiltro && filtrar(SEM_FILTRO)}>
                {!r ? (
                  '…'
                ) : r.vazios ? (
                  <>
                    <Icone nome="alerta" /> <b>{r.vazios}</b> de {r.postos} vagas sem ninguém
                  </>
                ) : (
                  <>
                    <Icone nome="certo" /> <b>{r.postos}</b> de {r.postos} vagas cobertas
                  </>
                )}
                {comFiltro && (plano.mensal ? ' no mês todo' : ' no período todo')}
              </a>
              <button className={problemas ? 'critica' : conferencia ? 'boa' : ''} onClick={() => setVerProblemas(true)} disabled={!problemas}>
                {conferencia && <Icone nome={problemas ? 'alerta' : 'certo'} />}
                {!conferencia ? '…' : problemas ? `${problemas} ${problemas > 1 ? 'regras quebradas' : 'regra quebrada'}` : 'Nenhuma regra quebrada'}
              </button>
              {r && (
                <span>
                  <b>{r.extra ? duracao(r.extra) : 'Sem'}</b> {r.extra ? 'de hora extra' : 'hora extra'}
                </span>
              )}
              {ajustes > 0 && (
                <span>
                  <Icone nome="cadeado" /> {ajustes} {ajustes > 1 ? 'dias mudados' : 'dia mudado'} à mão
                </span>
              )}
            </>
          )}
          <a className="legenda" href="#/turnos" title="Mudar os turnos">
            {plano.turnos.map((t) => (
              <span key={t.id} className="com-cor" title={`${t.inicio} às ${t.fim}`} style={{ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties}>
                {t.nome}{' '}
                <small>
                  {t.inicio}–{t.fim}
                </small>
              </span>
            ))}
          </a>
        </div>
      </div>

      {aberto && (
        <Balao ancora={aberto.ancora} rotulo="Mudar a escala" fechar={() => setAberto(null)}>
          {'pessoa' in aberto ? (
            <Trocas plano={plano} turnos={turnos} pessoa={aberto.pessoa} dia={aberto.dia} mudar={mudar} conferencia={conferencia} fechar={() => setAberto(null)} falhou={falhou} />
          ) : (
            <QuemCobre plano={plano} turnos={turnos} posto={aberto.posto} dia={aberto.dia} mudar={mudar} fechar={() => setAberto(null)} falhou={falhou} />
          )}
        </Balao>
      )}
      {verProblemas && conferencia && (
        <Janela titulo="O que quebra uma regra" fechar={() => setVerProblemas(false)}>
          <ul className="avisos">
            {conferencia.violacoes.map((v, i) => {
              const quem = plano.pessoas.find((p) => p.id === v.pessoa)
              return (
                <li key={i} className="critica">
                  <Icone nome="alerta" />
                  <span>
                    {quem && (
                      <button
                        className="nome"
                        onClick={() => {
                          setVerProblemas(false)
                          props.escolherPessoa(quem.id)
                        }}
                      >
                        {quem.nome}
                      </button>
                    )}{' '}
                    <b>{v.regra}</b>, {v.detalhe}
                  </span>
                </li>
              )
            })}
          </ul>
        </Janela>
      )}
    </>
  )
}

function Calculando({ andamento, parar }: { andamento: Andamento; parar: () => void }) {
  const [segundos, setSegundos] = useState(0)
  const [parando, setParando] = useState(false)
  // No ano, cada mês recomeça a conta.
  useEffect(() => setParando(false), [andamento.id])
  useEffect(() => {
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - andamento.comeco) / 1000)), 250)
    return () => clearInterval(t)
  }, [andamento.comeco])
  const { faltas, primeiras, fila, limite, lote } = andamento
  return (
    <div className="calculando" role="status">
      <span className="pulso" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      <span>
        {lote && lote.total > 1 && (
          <b>
            {lote.nome[0]!.toUpperCase() + lote.nome.slice(1)}, {lote.n} de {lote.total}.{' '}
          </b>
        )}
        <b>{fila ? 'Na fila: há outros cálculos rodando.' : 'Procurando a melhor escala.'}</b>
        {!fila && faltas !== null && (
          <>
            {' '}
            {faltas ? `${faltas} ${faltas > 1 ? 'vagas ainda vazias' : 'vaga ainda vazia'}` : 'Todas as vagas cobertas, agora equilibrando folgas e horas'}
            {primeiras !== null && primeiras > faltas && ` (começou com ${primeiras})`}
          </>
        )}
      </span>
      <span className="fraco" aria-hidden="true">
        {segundos} s{!fila && limite !== null && ` de até ${limite < 90 ? `${Math.round(limite)} s` : `${Math.ceil(limite / 60)} min`}`}
      </span>
      {faltas !== null && !fila && (
        <button
          disabled={parando}
          onClick={() => {
            setParando(true)
            parar()
          }}
        >
          {lote && lote.n < lote.total ? 'Parar neste mês' : 'Parar e usar esta'}
        </button>
      )}
    </div>
  )
}

interface PropsDoBalao {
  plano: Plano
  turnos: Map<string, Turno>
  dia: string
  mudar: Props['mudar']
  fechar: () => void
  falhou: (e: unknown) => void
}

function Trocas({ plano, turnos, pessoa, dia, mudar, conferencia, fechar, falhou }: PropsDoBalao & { pessoa: string; conferencia: Conferencia | null }) {
  const [opcoes, setOpcoes] = useState<{ posto: Posto; problemas: string[] }[] | null>(null)
  const quem = plano.pessoas.find((p) => p.id === pessoa)!
  const atual = plano.resultado!.atribuicoes[pessoa]?.[dia]
  const ajustado = dia in (plano.resultado!.ajustes[pessoa] ?? {})
  const problemas = conferencia?.violacoes.filter((v) => v.pessoa === pessoa && v.data === dia) ?? []
  useEffect(() => {
    api.trocas(plano, plano.resultado!.atribuicoes, pessoa, dia).then(setOpcoes, falhou)
  }, [plano, pessoa, dia, falhou])
  const usar = (posto: Posto | null) => {
    mudar((p) => ajustar(p, pessoa, dia, posto))
    fechar()
  }
  return (
    <div className="menu">
      <h3>
        {quem.nome}, {porExtenso(dia)}
      </h3>
      {problemas.map((v, i) => (
        <p className="critica" key={i}>
          <Icone nome="alerta" /> {v.regra}: {v.detalhe}
        </p>
      ))}
      {!opcoes && <p className="fraco">Vendo o que cabe…</p>}
      {opcoes?.map(({ posto, problemas }) => {
        const t = turnos.get(posto.turno)!
        const ligado = atual?.turno === posto.turno && atual.funcao === posto.funcao
        return (
          <button key={posto.turno + posto.funcao} aria-current={ligado} onClick={() => (ligado ? fechar() : usar(posto))}>
            <span className="com-cor" style={{ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties}>
              {t.nome}
              {quem.funcoes.length > 1 && `, ${posto.funcao}`}
              <small>
                {t.inicio} às {t.fim}
              </small>
              {!ligado &&
                problemas.map((x) => (
                  <small className="critica" key={x}>
                    <Icone nome="alerta" /> {x}
                  </small>
                ))}
            </span>
          </button>
        )
      })}
      {opcoes && (
        <button aria-current={!atual} onClick={() => (atual ? usar(null) : fechar())}>
          Folga
        </button>
      )}
      {ajustado && (
        <button
          onClick={() => {
            mudar((p) => soltarAjuste(p, pessoa, dia))
            fechar()
          }}
        >
          <span>
            Soltar esta mudança
            <small>O próximo cálculo pode escolher outra coisa</small>
          </span>
        </button>
      )}
    </div>
  )
}

function QuemCobre({ plano, turnos, posto, dia, mudar, fechar, falhou }: PropsDoBalao & { posto: Posto }) {
  const [opcoes, setOpcoes] = useState<{ pessoa: string; problemas: string[] }[] | null>(null)
  useEffect(() => {
    api.quemCobre(plano, plano.resultado!.atribuicoes, dia, posto).then(setOpcoes, falhou)
  }, [plano, dia, posto, falhou])
  const nomes = new Map(plano.pessoas.map((p) => [p.id, p.nome]))
  const livres = opcoes?.filter((o) => !o.problemas.length) ?? []
  const outros = opcoes?.filter((o) => o.problemas.length) ?? []
  const linha = ({ pessoa, problemas }: { pessoa: string; problemas: string[] }) => (
    <button
      key={pessoa}
      onClick={() => {
        mudar((p) => ajustar(p, pessoa, dia, posto))
        fechar()
      }}
    >
      <span>
        {nomes.get(pessoa)}
        {problemas.map((x) => (
          <small className="critica" key={x}>
            <Icone nome="alerta" /> {x}
          </small>
        ))}
      </span>
    </button>
  )
  return (
    <div className="menu">
      <h3>
        {posto.funcao}, {turnos.get(posto.turno)?.nome}, {porExtenso(dia)}
      </h3>
      {!opcoes && <p className="fraco">Vendo quem pode…</p>}
      {opcoes && !livres.length && <p>Ninguém pode entrar sem quebrar uma regra. É aqui que falta gente.</p>}
      {livres.length > 0 && <h3>Pode entrar</h3>}
      {livres.map(linha)}
      {outros.length > 0 && <h3>Quebra uma regra</h3>}
      {outros.map(linha)}
    </div>
  )
}
