import { useState } from 'react'
import { feriado } from '../historico'
import { Icone, Janela, Numero, corDoTurno } from '../pecas'
import { mudarTurno, novoId, pedir, removerFuncao, removerTurno, renomearFuncao, soFazem } from '../plano'
import { DIAS, DIAS_CURTOS, calendario, completa, curta, duracao, porExtenso, porSemana } from '../tempo'
import type { Diagnostico, Plano } from '../tipos'
import { Avisos } from './Pessoas'

export interface Props {
  plano: Plano
  diagnostico: Diagnostico | null
  mudar: (f: (p: Plano) => Plano) => void
  mudarComVolta: (texto: string, f: (p: Plano) => Plano) => void
}

const ZERO = [0, 0, 0, 0, 0, 0, 0]
const COMUNS = [
  { nome: 'Manhã', inicio: '06:00', fim: '15:24', intervalo: 60 },
  { nome: 'Tarde', inicio: '12:36', fim: '22:00', intervalo: 60 },
]

export const vagasDe = (p: Plano, f: string) => Object.values(p.necessidade[f] ?? {}).reduce((n, semana) => n + semana.reduce((a, b) => a + b, 0), 0)

export function Turnos({ plano, diagnostico, mudar, mudarComVolta }: Props) {
  return (
    <>
      {plano.turnos.length > 0 && <Avisos diagnostico={diagnostico} onde="turnos" />}
      {!plano.turnos.length && <p className="sem-nada">Nenhum turno ainda. Um turno é um horário de trabalho, com começo, fim e intervalo.</p>}
      {plano.turnos.length > 0 && (
        <div className="rolagem">
          <table className="lista estatica edicao pilha">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Começa</th>
                <th>Termina</th>
                <th>Intervalo (min)</th>
                <th>Trabalho</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {plano.turnos.map((t) => {
                const d = diagnostico?.turnos[t.id]
                return (
                  <tr key={t.id}>
                    <td>
                      <span className="com-cor" style={{ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties}>
                        <input aria-label="Nome do turno" value={t.nome} maxLength={80} onChange={(e) => e.target.value && mudar((p) => mudarTurno(p, { ...t, nome: e.target.value }))} />
                      </span>
                    </td>
                    <td data-rotulo="Começa">
                      <input type="time" aria-label={`Começo de ${t.nome}`} value={t.inicio} onChange={(e) => e.target.value && mudar((p) => mudarTurno(p, { ...t, inicio: e.target.value }))} />
                    </td>
                    <td data-rotulo="Termina">
                      <input type="time" aria-label={`Fim de ${t.nome}`} value={t.fim} onChange={(e) => e.target.value && mudar((p) => mudarTurno(p, { ...t, fim: e.target.value }))} />
                    </td>
                    <td data-rotulo="Intervalo">
                      <Numero rotulo={`Intervalo de ${t.nome}`} min={0} max={300} valor={t.intervalo} mudar={(n) => mudar((p) => mudarTurno(p, { ...t, intervalo: n }))} />
                    </td>
                    <td data-rotulo="Trabalho">
                      {d && duracao(d.trabalho)}
                      {!!d?.extra && <small className="nota">{duracao(d.extra)} de hora extra</small>}
                      {!!d?.noturno && <small className="nota">{duracao(d.noturno)} à noite</small>}
                    </td>
                    <td>
                      <button className="so-icone" aria-label={`Apagar ${t.nome}`} onClick={() => mudarComVolta(`Turno ${t.nome} apagado`, (p) => removerTurno(p, t.id))}>
                        <Icone nome="lixo" />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {plano.turnos.length < 12 && (
        <button className="discreto" onClick={() => mudar((p) => ({ ...p, turnos: [...p.turnos, { id: novoId(), nome: `Turno ${p.turnos.length + 1}`, inicio: '08:00', fim: '17:00', intervalo: 60 }] }))}>
          <Icone nome="mais" /> Adicionar turno
        </button>
      )}
      {!plano.turnos.length && (
        <button className="discreto" onClick={() => mudar((p) => ({ ...p, turnos: COMUNS.map((t) => ({ ...t, id: novoId() })) }))}>
          <Icone nome="mais" /> Começar com manhã e tarde
        </button>
      )}
      <p className="ajuda">Se o fim for menor que o começo, o turno vira a noite.</p>
    </>
  )
}

const NOVA = 'nova'

export function Vagas({ plano, diagnostico, mudar, mudarComVolta }: Props) {
  const [escolhida, setEscolhida] = useState(plano.funcoes[0] ?? NOVA)
  const [nova, setNova] = useState('')
  const [apagando, setApagando] = useState<string | null>(null)
  const f = plano.funcoes.includes(escolhida) || escolhida === NOVA ? escolhida : (plano.funcoes[0] ?? NOVA)
  const c = diagnostico?.capacidade[f]
  const aperto = c && c.minimo > c.tem

  return (
    <>
      <div className="abas" role="group" aria-label="Função">
        {plano.funcoes.map((x) => {
          const y = diagnostico?.capacidade[x]
          return (
            <button key={x} aria-pressed={x === f} onClick={() => setEscolhida(x)}>
              {x} <small>{vagasDe(plano, x)}</small>
              {y && y.minimo > y.tem && (
                <span className="alerta-item" role="img" aria-label="Falta gente para esta função" title="Falta gente para esta função">
                  <Icone nome="alerta" />
                </span>
              )}
            </button>
          )
        })}
        <button aria-pressed={f === NOVA} onClick={() => setEscolhida(NOVA)}>
          <Icone nome="mais" /> Nova função
        </button>
      </div>
      {f === NOVA ? (
        <form
          className="linha-nova"
          onSubmit={(e) => {
            e.preventDefault()
            const nome = nova.trim()
            if (!plano.funcoes.includes(nome)) mudar((p) => ({ ...p, funcoes: [...p.funcoes, nome] }))
            setEscolhida(nome)
            setNova('')
          }}
        >
          <input aria-label="Nova função" autoFocus placeholder="Nome, como Atendimento" value={nova} maxLength={80} onChange={(e) => setNova(e.target.value)} />
          <button disabled={!nova.trim()}>Adicionar função</button>
        </form>
      ) : (
        <>
          <div className="funcao-topo">
            <input
              key={f}
              className="titulo"
              aria-label="Nome da função"
              defaultValue={f}
              maxLength={80}
              onBlur={(e) => {
                const novo = e.target.value.trim()
                if (novo && novo !== f && !plano.funcoes.includes(novo)) {
                  mudar((p) => renomearFuncao(p, f, novo))
                  setEscolhida(novo)
                } else e.target.value = f
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <button
              className="so-icone"
              aria-label={`Apagar a função ${f}`}
              title="Apagar esta função"
              onClick={() => (soFazem(plano, f).length ? setApagando(f) : mudarComVolta(`Função ${f} apagada`, (p) => removerFuncao(p, f)))}
            >
              <Icone nome="lixo" />
            </button>
          </div>
          {apagando === f && (
            <ApagarFuncao
              plano={plano}
              funcao={f}
              fechar={() => setApagando(null)}
              apagar={(outra) => mudarComVolta(`Função ${f} apagada`, (p) => removerFuncao(p, f, outra))}
            />
          )}
          {!plano.turnos.length && (
            <p className="sem-nada">
              Antes das vagas, <a href="#/turnos">crie os turnos</a>.
            </p>
          )}
          {plano.turnos.length > 0 && (
            <div className="rolagem">
              <table className="vagas">
                <thead>
                  <tr>
                    <th>Turno</th>
                    {DIAS.map((d) => (
                      <th key={d}>{DIAS_CURTOS[d]}</th>
                    ))}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {plano.turnos.map((t) => {
                    const semana = plano.necessidade[f]?.[t.id] ?? ZERO
                    return (
                      <tr key={t.id}>
                        <th scope="row">
                          <span className="com-cor" style={{ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties}>
                            {t.nome}
                            <small>
                              {t.inicio} às {t.fim}
                            </small>
                          </span>
                        </th>
                        {semana.map((n, i) => (
                          <td key={i}>
                            <Numero
                              className={n ? '' : 'zero'}
                              rotulo={`${f}, ${t.nome}, ${DIAS_CURTOS[DIAS[i]!]}`}
                              min={0}
                              max={500}
                              valor={n}
                              mudar={(v) => mudar((p) => pedir(p, f, t.id, (p.necessidade[f]?.[t.id] ?? ZERO).map((x, j) => (j === i ? v : x))))}
                            />
                          </td>
                        ))}
                        <td>
                          {new Set(semana).size > 1 && (
                            <button className="discreto" onClick={() => mudar((p) => pedir(p, f, t.id, Array(7).fill(semana[0])))}>
                              Repetir a segunda
                            </button>
                          )}
                          {semana.some(Boolean) && (
                            <button className="so-icone" aria-label={`Apagar as vagas de ${t.nome}`} title="Apagar as vagas deste turno" onClick={() => mudarComVolta(`${f}, ${t.nome}: vagas apagadas`, (p) => pedir(p, f, t.id, ZERO))}>
                              <Icone nome="lixo" />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className={aperto ? 'conta-critica' : 'ajuda'}>
            {aperto && <Icone nome="alerta" />} {c && c.postos > 0 ? `Pede pelo menos ${c.minimo} ${c.minimo > 1 ? 'pessoas' : 'pessoa'}. A equipe tem ${c.tem}.` : 'Onde estiver zero, ninguém é escalado.'}
          </p>
        </>
      )}
    </>
  )
}

/** Quem só faz esta função não pode ficar sem nenhuma: ou passa para outra, ou sai. */
function ApagarFuncao({ plano, funcao, apagar, fechar }: { plano: Plano; funcao: string; apagar: (outra?: string) => void; fechar: () => void }) {
  const pessoas = soFazem(plano, funcao)
  const outras = plano.funcoes.filter((f) => f !== funcao)
  const [destino, setDestino] = useState(outras[0] ?? '')
  const varias = pessoas.length > 1
  return (
    <Janela titulo={`Apagar a função ${funcao}?`} fechar={fechar}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          fechar()
          apagar(destino || undefined)
        }}
      >
        <p>
          {pessoas
            .slice(0, 3)
            .map((p) => p.nome)
            .join(', ')}
          {pessoas.length > 3 && ` e mais ${pessoas.length - 3}`} só {varias ? 'fazem' : 'faz'} {funcao}.
        </p>
        <fieldset className="escolhas">
          <legend>O que acontece com {varias ? `as ${pessoas.length} pessoas` : 'essa pessoa'}</legend>
          {outras.map((f) => (
            <label key={f}>
              <input type="radio" name="destino" checked={destino === f} onChange={() => setDestino(f)} />
              <span>
                {varias ? 'Passam' : 'Passa'} a fazer {f}
              </span>
            </label>
          ))}
          <label>
            <input type="radio" name="destino" checked={!destino} onChange={() => setDestino('')} />
            <span>{varias ? 'Saem' : 'Sai'} da equipe</span>
          </label>
        </fieldset>
        <footer>
          <button type="button" onClick={fechar}>
            Cancelar
          </button>
          <button className="perigo">Apagar a função</button>
        </footer>
      </form>
    </Janela>
  )
}

/** O período inteiro para clicar. Um dia fechado de fora do período aparece embaixo. */
export function DiasFechados({ plano, mudar }: Props) {
  const dias = calendario(plano)
  const outros = plano.dias_fechados.filter((d) => !dias.includes(d)).toSorted()
  const abertos = dias.filter((d) => feriado(plano, d) && !plano.dias_fechados.includes(d))
  /** `de` é a data do feriado que está sendo corrigido. */
  const [novo, setNovo] = useState({ data: '', nome: '', de: '' })
  const virar = (d: string) =>
    mudar((p) => ({ ...p, dias_fechados: p.dias_fechados.includes(d) ? p.dias_fechados.filter((x) => x !== d) : [...p.dias_fechados, d] }))
  return (
    <>
      <p className="fraco">Clique num dia sem funcionamento. Ninguém é escalado nele. Feriado em que a equipe trabalha é dividido por igual ao longo do ano.</p>
      <div className="periodo" role="group" aria-label="Dias do período">
        {DIAS.map((d) => (
          <span key={d} aria-hidden="true">
            {DIAS_CURTOS[d]}
          </span>
        ))}
        {porSemana(dias)
          .flat()
          .map((d, i) => {
            if (!d) return <i key={i} />
            const fechado = plano.dias_fechados.includes(d)
            const festa = feriado(plano, d)
            return (
              <button key={d} aria-pressed={fechado} aria-label={`${porExtenso(d)}${festa ? `, ${festa}` : ''}`} title={festa ?? undefined} onClick={() => virar(d)}>
                {curta(d)}
                <small>{fechado ? 'fechado' : festa ? 'feriado' : ''}</small>
              </button>
            )
          })}
      </div>
      {abertos.length > 0 && (
        <button onClick={() => mudar((p) => ({ ...p, dias_fechados: [...p.dias_fechados, ...abertos] }))}>
          Fechar {abertos.length > 1 ? `nos ${abertos.length} feriados` : `em ${curta(abertos[0]!)}, ${feriado(plano, abertos[0]!)}`}
        </button>
      )}
      {outros.length > 0 && (
        <div className="etiquetas">
          {outros.map((d) => (
            <span className="etiqueta" key={d}>
              {porExtenso(d)}
              <button className="so-icone" aria-label={`Reabrir ${porExtenso(d)}`} onClick={() => virar(d)}>
                <Icone nome="fechar" />
              </button>
            </span>
          ))}
        </div>
      )}
      <h3 className="rotulo feriados-locais">Feriados da cidade e do estado</h3>
      <div className="etiquetas">
        {plano.feriados_locais.map((f) => (
          <span className="etiqueta" key={f.data}>
            <button className="texto" title="Mudar" onClick={() => setNovo({ ...f, de: f.data })}>
              {completa(f.data)}, {f.nome}
            </button>
            <button className="so-icone" aria-label={`Tirar ${f.nome}`} onClick={() => mudar((p) => ({ ...p, feriados_locais: p.feriados_locais.filter((x) => x.data !== f.data) }))}>
              <Icone nome="fechar" />
            </button>
          </span>
        ))}
      </div>
      <form
        className="linha-nova"
        onSubmit={(e) => {
          e.preventDefault()
          mudar((p) => ({ ...p, feriados_locais: [...p.feriados_locais.filter((x) => x.data !== novo.data && x.data !== novo.de), { data: novo.data, nome: novo.nome.trim() || 'Feriado' }].toSorted((a, b) => a.data.localeCompare(b.data)) }))
          setNovo({ data: '', nome: '', de: '' })
        }}
      >
        <input type="date" aria-label="Data do feriado" required value={novo.data} onChange={(e) => setNovo({ ...novo, data: e.target.value })} />
        <input aria-label="Nome do feriado" placeholder="Nome, como Aniversário da cidade" maxLength={60} value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} />
        <button disabled={!novo.data}>{novo.de ? 'Salvar' : 'Adicionar'}</button>
        {novo.de && (
          <button type="button" className="discreto" onClick={() => setNovo({ data: '', nome: '', de: '' })}>
            Cancelar
          </button>
        )}
      </form>
      <p className="ajuda">Os nacionais já estão no calendário. Carnaval e Corpus Christi não são feriado nacional: adicione se a sua cidade tiver.</p>
    </>
  )
}
