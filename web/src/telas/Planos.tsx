import { useEffect, useRef, useState } from 'react'
import { api, baixar } from '../api'
import { Balao, Campo, Icone, Janela } from '../pecas'
import { anteriorDe, doExemploAinda, equipeDe, lerCopia, maisPerto, travado, vazio } from '../plano'
import { type Periodo, hoje, noModo, nomeDoPeriodo, passar } from '../tempo'
import type { Plano } from '../tipos'
import { EscolherPeriodo } from './Periodo'

interface Props {
  planos: Plano[]
  atual: Plano
  /** Os planos ficam no servidor, e não neste navegador. */
  noServidor: boolean
  abrir: (...p: Plano[]) => void
  escolher: (id: string) => void
  mudar: (f: (p: Plano) => Plano) => void
  travar: (id: string, sim: boolean) => void
  apagar: (ids: string[], texto: string) => void
  /** Só a escala do período. A equipe continua. */
  apagarEscala: (id: string) => void
  abrirExemplo: (id: string) => Promise<void>
  /** Abre a escala deste período, ou cria uma com a mesma equipe. */
  irPara: (p: Periodo) => void
  falhou: (e: unknown) => void
}

export function MenuDePlanos({ planos, atual, noServidor, abrir, escolher, mudar, travar, apagar, apagarEscala, abrirExemplo, irPara, falhou }: Props) {
  const [ancora, setAncora] = useState<HTMLElement | null>(null)
  const [janela, setJanela] = useState<'novo' | 'nome' | null>(null)
  /** O plano que alguém pediu para apagar, à espera do sim. */
  const [apagando, setApagando] = useState<Plano[] | null>(null)
  const fechar = () => setAncora(null)
  const copia = useCopia(abrir, falhou)
  /** Uma linha por equipe. Os meses dela ficam na visão Ano. */
  const equipes = [...new Set(planos.map((p) => p.equipe))].map((id) => planos.filter((p) => p.equipe === id))
  const desta = planos.filter((p) => p.equipe === atual.equipe)
  const exemplo = doExemploAinda(desta)
  const fazer = (f: () => void) => () => {
    fechar()
    f()
  }

  return (
    <>
      <button className="seletor" aria-haspopup="dialog" aria-expanded={!!ancora} onClick={(e) => setAncora(ancora ? null : e.currentTarget)}>
        <span>
          <b>{atual.nome}</b>
          <small>
            {nomeDoPeriodo(atual)}
            {exemplo && <em>exemplo</em>}
          </small>
        </span>
        <Icone nome="baixo" />
      </button>
      {ancora && (
        <Balao ancora={ancora} rotulo="Planos" fechar={fechar}>
          <div className="menu">
            <button className="destaque" onClick={fazer(() => setJanela('novo'))}>
              <Icone nome="mais" /> Criar plano
            </button>
            {equipes.length > 1 && <h3>Abrir</h3>}
            {equipes.length > 1 &&
              equipes.map((e) => {
                const p = e.some((x) => x.id === atual.id) ? atual : maisPerto(e)!
                return (
                  <div className="com-lixo" key={p.equipe}>
                    <button aria-current={p.equipe === atual.equipe} onClick={fazer(() => escolher(p.id))}>
                      <span>
                        {p.nome}
                        <small>
                          {nomeDoPeriodo(p)}
                          {e.length > 1 && ` e mais ${e.length - 1}`}
                        </small>
                      </span>
                    </button>
                    <button className="so-icone" aria-label={`Apagar o plano ${p.nome}`} title="Apagar este plano" onClick={fazer(() => setApagando(e))}>
                      <Icone nome="lixo" />
                    </button>
                  </div>
                )
              })}
            <h3>{atual.nome}</h3>
            {exemplo && <p className="ajuda">Exemplo, com pessoas fictícias. Mexa à vontade, ou apague.</p>}
            <button onClick={fazer(() => setJanela('nome'))}>Mudar o nome</button>
            <button onClick={fazer(() => (location.hash = '/periodo'))}>Gerar outro mês, quinzena ou semana</button>
            <button disabled={!atual.resultado} onClick={fazer(() => irPara(passar(atual, 1)))}>
              <span>
                Ir para o próximo período
                <small>{nomeDoPeriodo(passar(atual, 1))}</small>
              </span>
            </button>
            <button onClick={fazer(() => (location.hash = '/escala/ano'))}>Ver o ano inteiro</button>
            {atual.resultado && <button onClick={fazer(() => travar(atual.id, !travado(atual)))}>{travado(atual) ? 'Destravar este período' : 'Travar este período'}</button>}
            <button onClick={fazer(() => baixar(JSON.stringify({ planos: desta }), `${atual.nome}.json`))}>
              <span>
                Salvar uma cópia em arquivo
                {desta.length > 1 && <small>Com os {desta.length} períodos desta equipe</small>}
              </span>
            </button>
            <button onClick={copia.escolher}>Abrir uma cópia</button>
            {(atual.resultado || desta.length > 1) && (
              <button className="apaga" onClick={fazer(() => apagarEscala(atual.id))}>
                <Icone nome="lixo" />
                <span>
                  Apagar só a escala
                  <small>{nomeDoPeriodo(atual)}. A equipe fica</small>
                </span>
              </button>
            )}
            <button className="apaga" onClick={fazer(() => setApagando(desta))}>
              <Icone nome="lixo" />
              <span>
                Apagar este plano
                <small>Pessoas, turnos, regras e escalas</small>
              </span>
            </button>
            <p className="ajuda">{noServidor ? 'Tudo fica no servidor. Quem tem conta de gestor vê os mesmos planos.' : 'Os planos ficam só neste navegador. Para levar a outro computador, salve uma cópia.'}</p>
          </div>
        </Balao>
      )}
      {copia.campo}
      {apagando && (
        <ApagarPlano
          planos={apagando}
          noServidor={noServidor}
          fechar={() => setApagando(null)}
          apagar={() =>
            apagar(
              apagando.map((p) => p.id),
              `${apagando[0]!.nome}: plano apagado`,
            )
          }
        />
      )}
      {janela === 'novo' && <NovoPlano atual={atual} noServidor={noServidor} abrir={abrir} abrirExemplo={abrirExemplo} fechar={() => setJanela(null)} falhou={falhou} />}
      {janela === 'nome' && <NomeDoPlano plano={atual} mudar={mudar} fechar={() => setJanela(null)} />}
    </>
  )
}

/** Abrir um arquivo salvo por "Salvar uma cópia". */
function useCopia(abrir: Props['abrir'], falhou: Props['falhou']) {
  const arquivo = useRef<HTMLInputElement>(null)
  const campo = (
    <input
      ref={arquivo}
      type="file"
      accept=".json,application/json"
      hidden
      onChange={async (e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        try {
          abrir(...lerCopia(await f.text()))
        } catch (erro) {
          falhou(erro)
        }
      }}
    />
  )
  return { campo, escolher: () => arquivo.current?.click() }
}

/** Ainda não há plano nenhum: conta nova, ou quem apagou todos. */
export function SemPlano({ noServidor, abrir, abrirExemplo, falhou }: Pick<Props, 'noServidor' | 'abrir' | 'abrirExemplo' | 'falhou'>) {
  const [criando, setCriando] = useState(false)
  const copia = useCopia(abrir, falhou)
  return (
    <section className="vazio">
      <h2>Nenhum plano ainda</h2>
      <p>Um plano guarda a equipe, os turnos, as regras e as escalas. Crie o seu e diga quem trabalha nele.</p>
      <div className="botoes">
        <button className="principal" onClick={() => setCriando(true)}>
          <Icone nome="mais" /> Criar plano
        </button>
        <button onClick={copia.escolher}>Abrir uma cópia</button>
      </div>
      <a href="#/ajuda">Veja como se faz</a>
      {copia.campo}
      {criando && <NovoPlano atual={null} noServidor={noServidor} abrir={abrir} abrirExemplo={abrirExemplo} fechar={() => setCriando(false)} falhou={falhou} />}
    </section>
  )
}

function ApagarPlano({ planos, noServidor, apagar, fechar }: { planos: Plano[]; noServidor: boolean; apagar: () => void; fechar: () => void }) {
  const { nome, turnos } = planos[0]!
  const pessoas = new Set(planos.flatMap((p) => p.pessoas.map((x) => x.id))).size
  const escalas = planos.filter((p) => p.resultado).length
  const conta = (n: number, um: string, varios: string) => (n ? `${n} ${n > 1 ? varios : um}` : '')
  const partes = [conta(pessoas, 'pessoa', 'pessoas'), conta(turnos.length, 'turno', 'turnos'), conta(escalas, 'escala', 'escalas')].filter(Boolean)
  return (
    <Janela titulo={`Apagar ${nome}?`} fechar={fechar}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          fechar()
          apagar()
        }}
      >
        <p>
          {partes.length ? `Isto apaga ${partes.join(', ').replace(/, ([^,]*)$/, ' e $1')}, com as vagas e as regras.` : 'O plano ainda está vazio.'}
          {noServidor && ' Some para todos os gestores, e quem só via esta escala deixa de ver.'}
        </p>
        <footer>
          <button type="button" onClick={fechar}>
            Cancelar
          </button>
          <button className="perigo">Apagar o plano</button>
        </footer>
      </form>
    </Janela>
  )
}

function NovoPlano({ atual, noServidor, abrir, abrirExemplo, fechar, falhou }: Pick<Props, 'noServidor' | 'abrir' | 'abrirExemplo' | 'falhou'> & { atual: Plano | null; fechar: () => void }) {
  const [nome, setNome] = useState('')
  const [periodo, setPeriodo] = useState(() => passar(noModo({ inicio: hoje(), semanas: 1 }, 'mensal'), 1))
  const [base, setBase] = useState('vazio')
  const [exemplos, setExemplos] = useState<{ id: string; nome: string; resumo: string }[]>([])
  // Com conta, os planos são de verdade: exemplo com gente inventada não entra na lista.
  useEffect(() => {
    if (!noServidor) api.exemplos().then(setExemplos, falhou)
  }, [noServidor, falhou])
  const deExemplo = exemplos.some((e) => e.id === base)

  const opcoes = [
    { id: 'vazio', nome: 'Do zero', resumo: 'Vazio. Você coloca as pessoas, os turnos e as vagas' },
    ...(!atual || doExemploAinda([atual]) ? [] : [{ id: 'atual', nome: `Com a equipe de ${atual.nome}`, resumo: 'Copia pessoas, turnos e regras' }]),
    ...exemplos.map((e) => ({ ...e, nome: `Exemplo: ${e.nome}` })),
  ]

  return (
    <Janela titulo="Criar plano" fechar={fechar}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const titulo = nome.trim() || 'Minha escala'
          if (deExemplo) abrirExemplo(base).catch(falhou)
          else if (base === 'atual' && atual) abrir({ ...vazio(titulo, periodo), ...equipeDe(atual), nome: titulo, anterior: anteriorDe([atual], atual, periodo.inicio) })
          else abrir(vazio(titulo, periodo))
          location.hash = deExemplo ? '/escala' : base === 'atual' ? '/turnos' : '/pessoas'
          fechar()
        }}
      >
        {opcoes.length > 1 && (
          <fieldset className="escolhas">
            <legend>Começar</legend>
            {opcoes.map((o) => (
              <label key={o.id}>
                <input type="radio" name="base" checked={base === o.id} onChange={() => setBase(o.id)} />
                <span>
                  {o.nome}
                  <small>{o.resumo}</small>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {!deExemplo && (
          <>
            <Campo rotulo="Nome do plano">
              <input value={nome} maxLength={120} placeholder="Minha escala" onChange={(e) => setNome(e.target.value)} />
            </Campo>
            <EscolherPeriodo valor={periodo} mudar={setPeriodo} />
          </>
        )}
        <footer>
          <button className="principal">Criar plano</button>
        </footer>
      </form>
    </Janela>
  )
}

function NomeDoPlano({ plano, mudar, fechar }: { plano: Plano; mudar: Props['mudar']; fechar: () => void }) {
  return (
    <Janela titulo="Nome do plano" fechar={fechar}>
      <form
        className="formulario"
        onSubmit={(e) => {
          e.preventDefault()
          fechar()
        }}
      >
        <Campo rotulo="Nome do plano">
          <input value={plano.nome} maxLength={120} onChange={(e) => mudar((p) => ({ ...p, nome: e.target.value || 'Plano' }))} />
        </Campo>
      </form>
    </Janela>
  )
}
