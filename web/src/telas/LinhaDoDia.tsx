import { feriado } from '../historico'
import { Icone, corDoTurno } from '../pecas'
import { DIAS_CURTOS, curta, diaDaSemana, fimDeSemana, indiceDaSemana, porExtenso, relogio, somar, trechos } from '../tempo'
import type { Pessoa, Turno } from '../tipos'
import type { PropsDaVisao } from './Escala'

const PASSO = 30

interface Barra {
  pessoa: Pessoa
  turno: Turno
  funcao: string
  partes: [number, number][]
  ontem: boolean
}

/** Um dia hora a hora: quem está em cada momento e quantas pessoas isso dá. */
export function LinhaDoDia({ plano, dias, dia, turnos, escolherDia, trocar, funcao, escolhidas }: PropsDaVisao) {
  const atribuicoes = plano.resultado!.atribuicoes
  const ontem = somar(dia, -1)
  const vagas = (d: string) =>
    plano.dias_fechados.includes(d)
      ? []
      : plano.turnos.flatMap((t) =>
          plano.funcoes.filter((f) => !funcao || f === funcao).map((f) => ({ t, n: plano.necessidade[f]?.[t.id]?.[indiceDaSemana(d)] ?? 0 })),
        )

  // A conta de presentes é da equipe toda. O filtro de pessoas só escolhe quais barras aparecem.
  const barras: Barra[] = plano.pessoas
    .filter((p) => !funcao || p.funcoes.includes(funcao))
    .flatMap((pessoa) =>
      [dia, ontem].flatMap((d) => {
        const posto = atribuicoes[pessoa.id]?.[d]
        const turno = posto ? turnos.get(posto.turno) : turnos.get((d < plano.inicio && plano.anterior[pessoa.id]?.[d]) || '')
        if (!turno || (posto && funcao && posto.funcao !== funcao)) return []
        const recuo = d === ontem ? 1440 : 0
        const partes = trechos(turno).map(([a, b]) => [a - recuo, b - recuo] as [number, number])
        return [{ pessoa, turno, funcao: posto?.funcao ?? '', partes, ontem: !!recuo }]
      }),
    )
    .filter((b) => !b.ontem || b.partes.at(-1)![1] > 0)
    .toSorted((a, b) => a.partes[0]![0] - b.partes[0]![0] || a.pessoa.nome.localeCompare(b.pessoa.nome))

  const mostradas = escolhidas.size ? barras.filter((b) => escolhidas.has(b.pessoa.id)) : barras
  const deHoje = plano.turnos.flatMap(trechos)
  const viraANoite = barras.some((b) => b.ontem)
  const inicio = viraANoite ? 0 : Math.floor(Math.min(...deHoje.map(([a]) => a), 1440) / 60) * 60
  const fim = Math.max(Math.ceil(Math.max(...deHoje.map(([, b]) => b), inicio + 60) / 60) * 60, inicio + 60)
  const pct = (m: number) => `${((m - inicio) / (fim - inicio)) * 100}%`
  const horas = Array.from({ length: (fim - inicio) / 60 + 1 }, (_, i) => inicio + i * 60)

  // Presentes e pedidos a cada meia hora. O turno conta inteiro: a hora do intervalo é combinada no dia,
  // e tirar todos ao mesmo tempo desenharia um buraco que não existe.
  const pedidos = [
    ...vagas(dia).map(({ t, n }) => ({ n, partes: trechos(t) })),
    ...(ontem < plano.inicio ? [] : vagas(ontem)).map(({ t, n }) => ({ n, partes: trechos(t).map(([a, b]) => [a - 1440, b - 1440] as [number, number]) })),
  ]
  const dentro = (partes: [number, number][], m: number) => partes[0]![0] <= m && m < partes.at(-1)![1]
  const colunas = Array.from({ length: (fim - inicio) / PASSO }, (_, i) => {
    const m = inicio + i * PASSO + PASSO / 2
    return {
      m: inicio + i * PASSO,
      tem: barras.filter((b) => dentro(b.partes, m)).length,
      porTurno: plano.turnos.map((t) => [t.id, barras.filter((b) => b.turno.id === t.id && dentro(b.partes, m)).length] as const).filter(([, n]) => n),
      pede: pedidos.reduce((s, x) => s + (dentro(x.partes, m) ? x.n : 0), 0),
    }
  })
  const topo = Math.max(1, ...colunas.map((c) => Math.max(c.tem, c.pede)))
  const pico = colunas.reduce((a, b) => (b.tem > a.tem ? b : a), colunas[0]!)
  const i = dias.indexOf(dia)

  return (
    <div className="dia">
      <div className="dias" role="group" aria-label="Dia">
        <button className="so-icone" aria-label="Dia anterior" disabled={i <= 0} onClick={() => escolherDia(dias[i - 1]!)}>
          <Icone nome="antes" />
        </button>
        <div className="dias-faixa">
          {dias.map((d) => (
            <button key={d} className={fimDeSemana(d) ? 'fds' : ''} aria-current={d === dia ? 'date' : undefined} onClick={() => escolherDia(d)}>
              {DIAS_CURTOS[diaDaSemana(d)]}
              <br />
              {curta(d)}
            </button>
          ))}
        </div>
        <button className="so-icone" aria-label="Dia seguinte" disabled={i >= dias.length - 1} onClick={() => escolherDia(dias[i + 1]!)}>
          <Icone nome="depois" />
        </button>
      </div>

      <h2>
        {porExtenso(dia)[0]!.toUpperCase() + porExtenso(dia).slice(1)}
        {feriado(plano, dia) && `, ${feriado(plano, dia)}`}
        {pico.tem > 0 && (
          <small>
            {barras.filter((b) => !b.ontem).length} pessoas entram. O pico é {pico.tem}, às {relogio(pico.m)}.
          </small>
        )}
      </h2>
      {!barras.length ? (
        <p className="fraco">Ninguém trabalha neste dia.</p>
      ) : (
        <div className="rolagem">
          <div className="linha-do-tempo">
            <div className="linha movimento">
              <span className="quem">
                Presentes <small>por turno; o traço é o pedido</small>
              </span>
              <div className="trilho colunas" role="img" aria-label={`De ${relogio(inicio)} a ${relogio(fim)}, até ${pico.tem} pessoas ao mesmo tempo`}>
                {colunas.map((c) => (
                  <span key={c.m} title={`${relogio(c.m)}: ${c.tem} presentes, ${c.pede} pedidos`}>
                    {c.porTurno.map(([t, n]) => (
                      <i key={t} style={{ height: `${(n / topo) * 100}%`, background: corDoTurno(plano, t) }} />
                    ))}
                    {c.tem < c.pede && <i className="menos" style={{ height: `${((c.pede - c.tem) / topo) * 100}%` }} />}
                    {c.pede > 0 && <em style={{ bottom: `${(c.pede / topo) * 100}%` }} />}
                  </span>
                ))}
              </div>
            </div>
            <div className="linha horas" aria-hidden="true">
              <span className="quem" />
              <div className="trilho">
                {horas.map((h, k) => (
                  <span key={h} className={k % 2 && horas.length > 16 ? 'impar' : ''} style={{ left: pct(h) }}>
                    {relogio(h).slice(0, 2)}h
                  </span>
                ))}
              </div>
            </div>
            {!mostradas.length && <p className="fraco">Nenhuma das pessoas escolhidas trabalha neste dia.</p>}
            {mostradas.map((b) => {
              const [a, z] = [b.partes[0]![0], b.partes.at(-1)![1]]
              return (
                <div className="linha" key={b.pessoa.id + b.ontem}>
                  <span className="quem">
                    {b.pessoa.nome}
                    <small>{b.funcao}</small>
                  </span>
                  <div className="trilho">
                    <button
                      className="turno"
                      style={{ '--cor': corDoTurno(plano, b.turno.id), left: pct(Math.max(a, inicio)), width: `calc(${pct(z)} - ${pct(Math.max(a, inicio))})` } as React.CSSProperties}
                      aria-label={`${b.pessoa.nome}, ${b.turno.nome}, ${b.turno.inicio} às ${b.turno.fim}${b.ontem ? ', desde a véspera' : ''}`}
                      onClick={(e) => trocar(e.currentTarget, b.pessoa.id, b.ontem ? ontem : dia)}
                      disabled={b.ontem && ontem < plano.inicio}
                    >
                      <span>{b.ontem ? `até ${b.turno.fim}` : `${b.turno.inicio} às ${b.turno.fim}`}</span>
                    </button>
                    {b.partes.length > 1 && b.partes[0]![1] >= inicio && (
                      <i className="pausa" title="Intervalo, no meio do turno" style={{ left: pct(b.partes[0]![1]), width: `calc(${pct(b.partes[1]![0])} - ${pct(b.partes[0]![1])})` }} />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
      <p className="ajuda nota-do-dia">A faixa apagada é o intervalo, desenhado no meio do turno. O horário dele é combinado no dia, por isso os presentes contam o turno inteiro.</p>
    </div>
  )
}
