import { Fragment, useMemo, useState } from 'react'
import { assinatura } from '../api'
import { diasFeitos, leitor } from '../historico'
import { Balao, Icone } from '../pecas'
import { mesmoPeriodo, modeloDaEquipe, terminou, travado, vagasVazias } from '../plano'
import { MESES, type Periodo, ausente, calendario, hoje, nomeDoPeriodo } from '../tempo'
import type { Conta, Pessoa, Plano } from '../tipos'

type Medida = 'domingos' | 'noites' | 'feriados' | 'dias' | 'folgas'
const MEDIDAS: Record<Medida, string> = { domingos: 'Domingos', noites: 'Noites', feriados: 'Feriados', dias: 'Dias', folgas: 'Folgas' }
/** As que o cálculo divide por igual ao longo do ano. */
const DIVIDIDAS: Medida[] = ['domingos', 'noites', 'feriados']

interface Props {
  plano: Plano
  daEquipe: Plano[]
  /** As pessoas e a função marcadas no filtro. */
  escolhidas: Set<string>
  funcao: string
  limparFiltro?: () => void
  contas: boolean
  ocupado: boolean
  falta: string | null
  escolher: (id: string) => void
  escolherPessoa: (id: string) => void
  gerarVarios: (periodos: Periodo[]) => void
  publicar: (ids: string[], sim: boolean) => void
  travar: (id: string, sim: boolean) => void
  apagarEscala: (id: string) => void
}

const mesDe = (ano: number, i: number): Periodo => ({ inicio: `${ano}-${String(i + 1).padStart(2, '0')}-01`, semanas: 1, mensal: true })

/** Os doze meses de uma vez: o que já está pronto, e quanto cada pessoa fez. */
export function Ano({ plano, daEquipe, escolhidas, funcao, limparFiltro, contas, ocupado, falta, escolher, escolherPessoa, gerarVarios, publicar, travar, apagarEscala }: Props) {
  const [ano, setAno] = useState(() => Number(plano.inicio.slice(0, 4)))
  const [medida, setMedida] = useState<Medida>('domingos')
  const [aberto, setAberto] = useState<{ i: number; ancora: HTMLElement } | null>(null)
  const planos = useMemo(() => [plano, ...daEquipe], [plano, daEquipe])
  const equipe = useMemo(() => modeloDaEquipe(planos), [planos])

  const meses = useMemo(
    () =>
      MESES.map((nome, i) => {
        const periodo = mesDe(ano, i)
        const p = planos.find((x) => mesmoPeriodo(x, periodo))
        const semanas = p?.resultado ? [] : planos.filter((x) => !x.mensal && x.resultado && calendario(x).some((d) => d.startsWith(periodo.inicio.slice(0, 7))))
        const pronto = p?.resultado ? p : undefined
        const preso = !!pronto && travado(pronto)
        const velha = !!pronto && !preso && pronto.resultado!.assinatura !== assinatura(pronto)
        // O que já está publicado só muda se alguém abrir o mês e gerar de novo.
        const pendente = p ? !travado(p) && !p.publicado && (!pronto || velha) : periodo.inicio > hoje() && !semanas.length
        return { nome, periodo, pronto, semanas, preso, velha, pendente, vazias: pronto ? vagasVazias(pronto) : 0 }
      }),
    [planos, ano],
  )

  const contagem = useMemo(() => {
    const porPessoa = new Map<string, Record<Medida, Conta>[]>()
    const saiu = new Map<string, Pessoa>()
    const atuais = new Set(equipe.pessoas.map((x) => x.id))
    const ler = leitor(planos)
    for (const [d, p] of diasFeitos(planos, `${ano}-01-01`, `${ano + 1}-01-01`))
      for (const x of p.pessoas) {
        const dia = ler(p, x, d)
        if (!dia) continue
        const [, trabalhou] = dia.dias
        if (trabalhou && !atuais.has(x.id)) saiu.set(x.id, x)
        if (!porPessoa.has(x.id)) porPessoa.set(x.id, MESES.map(() => ({ domingos: { fez: 0, podia: 0 }, noites: { fez: 0, podia: 0 }, feriados: { fez: 0, podia: 0 }, dias: { fez: 0, podia: 0 }, folgas: { fez: 0, podia: 0 } })))
        const mes = porPessoa.get(x.id)![Number(d.slice(5, 7)) - 1]!
        const folgas: [boolean, boolean] = [true, !trabalhou && !ausente(x, d)]
        for (const [m, [podia, fez]] of Object.entries({ ...dia, folgas }) as [Medida, [boolean, boolean]][]) {
          if (podia) mes[m].podia++
          if (fez) mes[m].fez++
        }
      }
    return { porPessoa, saiu: [...saiu.values()] }
  }, [planos, equipe, ano])

  const passa = (p: Pessoa) => (!funcao || p.funcoes.includes(funcao)) && (!escolhidas.size || escolhidas.has(p.id))
  const todas = [...equipe.pessoas, ...contagem.saiu]
  const funcoes = [...new Set([...equipe.funcoes, ...todas.map((p) => p.funcoes[0]!)])]
  const grupos = funcoes.map((f) => [f, todas.filter((p) => p.funcoes[0] === f)] as const).filter(([, g]) => g.some(passa))
  const soma = (id: string): Conta =>
    (contagem.porPessoa.get(id) ?? []).reduce((a, m) => ({ fez: a.fez + m[medida].fez, podia: a.podia + m[medida].podia }), { fez: 0, podia: 0 })
  const dividida = DIVIDIDAS.includes(medida)

  const pendentes = meses.filter((m) => m.pendente)
  const primeira = meses.indexOf(pendentes[0]!)
  const feitos = meses.filter((m) => m.pronto).length
  // Depois de refazer um mês, os seguintes passam pela conferência da virada: por isso vão todos na lista.
  const daFila = primeira < 0 ? [] : meses.slice(primeira).filter((m) => m.pendente || (m.pronto && !m.preso && !m.pronto.publicado))
  const paraPublicar = meses.filter((m) => m.pronto && !m.pronto.publicado && !terminou(m.pronto))
  const m = aberto && meses[aberto.i]!

  return (
    <>
      <div className="filtros" role="group" aria-label="Ano">
        <div className="passador">
          <button className="so-icone" aria-label="Ano anterior" onClick={() => setAno(ano - 1)}>
            <Icone nome="antes" />
          </button>
          <b aria-live="polite">{ano}</b>
          <button className="so-icone" aria-label="Próximo ano" onClick={() => setAno(ano + 1)}>
            <Icone nome="depois" />
          </button>
        </div>
        <div className="visoes" role="group" aria-label="O que contar">
          {(Object.keys(MEDIDAS) as Medida[]).map((x) => (
            <button key={x} aria-pressed={x === medida} onClick={() => setMedida(x)}>
              {MEDIDAS[x]}
            </button>
          ))}
        </div>
        <div className="botoes">
          {limparFiltro && (
            <button className="discreto" onClick={limparFiltro}>
              Limpar o filtro
            </button>
          )}
          {contas && paraPublicar.length > 0 && (
            <button onClick={() => publicar(paraPublicar.map((x) => x.pronto!.id), true)}>
              Publicar {paraPublicar.length} {paraPublicar.length > 1 ? 'meses' : 'mês'}
            </button>
          )}
          <button className={pendentes.length ? 'principal' : ''} disabled={ocupado || !!falta || !pendentes.length} onClick={() => gerarVarios(daFila.map((x) => x.periodo))}>
            {falta ?? (!pendentes.length ? (feitos ? 'Tudo em dia' : 'Este ano já passou') : pendentes.length > 1 ? `Gerar ${pendentes.length} meses` : `Gerar ${pendentes[0]!.nome}`)}
          </button>
        </div>
      </div>

      <p className="so-papel titulo-do-ano">
        {ano}: {MEDIDAS[medida].toLowerCase()} de cada pessoa
      </p>
      <div className="corpo">
        <table className="escala tabela-do-ano">
          <thead>
            <tr>
              <th>Pessoa</th>
              {meses.map((x, i) => (
                <th key={x.nome}>
                  <button aria-haspopup="dialog" title={nomeDoPeriodo(x.periodo)} onClick={(e) => setAberto(aberto?.i === i ? null : { i, ancora: e.currentTarget })}>
                    <b>{x.nome.slice(0, 3)}</b>
                    <EstadoDoMes {...x} />
                  </button>
                </th>
              ))}
              <th className="num">Total</th>
              {dividida && (
                <th className="num" title="Quantos a mais ou a menos do que a média do grupo, contando só os dias em que a pessoa podia trabalhar">
                  Diferença
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {grupos.map(([f, g]) => {
              const contas = g.map((p) => soma(p.id))
              const [fez, podia] = [contas.reduce((n, c) => n + c.fez, 0), contas.reduce((n, c) => n + c.podia, 0)]
              return (
                <Fragment key={f}>
                  {grupos.length > 1 && (
                    <tr className="grupo">
                      <th colSpan={dividida ? 15 : 14}>
                        <span>{f}</span>
                      </th>
                    </tr>
                  )}
                  {g.filter(passa).map((p) => {
                    const total = soma(p.id)
                    const dif = podia ? Math.round(total.fez - (fez / podia) * total.podia) : 0
                    const deste = contagem.porPessoa.get(p.id)
                    return (
                      <tr key={p.id}>
                        <th scope="row">
                          <button className="nome" title={contagem.saiu.includes(p) ? 'Não está mais na equipe' : undefined} onClick={() => escolherPessoa(p.id)}>
                            {p.nome}
                          </button>
                        </th>
                        {meses.map((x, i) => {
                          const c = deste?.[i]?.[medida]
                          const tem = !!deste && (x.pronto || x.semanas.length > 0)
                          return (
                            <td key={x.nome} className={tem && c!.fez ? 'num' : 'num fraco'}>
                              {tem ? c!.fez : ''}
                            </td>
                          )
                        })}
                        <td className="num total">{total.podia ? total.fez : ''}</td>
                        {dividida && <td className="num">{!total.podia ? '' : dif > 0 ? `+${dif}` : dif < 0 ? `−${-dif}` : '0'}</td>}
                      </tr>
                    )
                  })}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {!grupos.length && <p className="nada fraco">{equipe.pessoas.length ? 'Nenhuma pessoa passa neste filtro.' : 'A equipe ainda está vazia.'}</p>}
      </div>

      {m && (
        <Balao key={aberto.i} ancora={aberto.ancora} rotulo={nomeDoPeriodo(m.periodo)} fechar={() => setAberto(null)}>
          <div className="menu">
            <h3>{nomeDoPeriodo(m.periodo)}</h3>
            {m.velha && <p className="fraco">Algo mudou depois de gerar.</p>}
            {m.pronto ? (
              <button onClick={() => escolher(m.pronto!.id)}>Abrir a escala</button>
            ) : (
              m.semanas.map((x) => (
                <button key={x.id} onClick={() => escolher(x.id)}>
                  Abrir {nomeDoPeriodo(x)}
                </button>
              ))
            )}
            {!m.preso && (!m.pronto || m.velha) && (
              <button
                disabled={ocupado || !!falta}
                onClick={() => {
                  setAberto(null)
                  gerarVarios([m.periodo])
                }}
              >
                {m.pronto ? 'Gerar de novo' : `Gerar ${m.nome}`}
              </button>
            )}
            {contas && m.pronto && (
              <button
                onClick={() => {
                  publicar([m.pronto!.id], !m.pronto!.publicado)
                  setAberto(null)
                }}
              >
                <span>
                  {m.pronto.publicado ? 'Tirar da vista da equipe' : 'Publicar'}
                  <small>{m.pronto.publicado ? 'Cada pessoa já vê a própria escala' : 'Cada pessoa passa a ver a própria escala'}</small>
                </span>
              </button>
            )}
            {m.pronto && (
              <button
                onClick={() => {
                  travar(m.pronto!.id, !m.preso)
                  setAberto(null)
                }}
              >
                <span>
                  {m.preso ? 'Destravar' : 'Travar'}
                  <small>{m.preso ? 'Para corrigir um dia' : 'Nada muda nele até destravar'}</small>
                </span>
              </button>
            )}
            {(m.pronto ? [m.pronto] : m.semanas).map((x) => (
              <button
                key={x.id}
                className="apaga"
                disabled={ocupado}
                onClick={() => {
                  apagarEscala(x.id)
                  setAberto(null)
                }}
              >
                <Icone nome="lixo" /> Apagar {m.pronto ? 'esta escala' : nomeDoPeriodo(x)}
              </button>
            ))}
          </div>
        </Balao>
      )}
    </>
  )
}

function EstadoDoMes({ pronto, semanas, preso, velha, vazias, periodo }: { pronto?: Plano; semanas: Plano[]; preso: boolean; velha: boolean; vazias: number; periodo: Periodo }) {
  if (!pronto) return <small>{semanas.length ? 'por semana' : periodo.inicio > hoje() ? 'não gerado' : 'sem escala'}</small>
  if (velha)
    return (
      <small className="mudou">
        <Icone nome="alerta" /> mudou
      </small>
    )
  if (vazias) return <small className="critica">{vazias > 1 ? `${vazias} vagas` : '1 vaga'}</small>
  if (preso)
    return (
      <small>
        <Icone nome="cadeado" /> travado
      </small>
    )
  return <small className="boa">{pronto.publicado ? 'publicado' : 'gerado'}</small>
}
