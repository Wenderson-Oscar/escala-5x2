import { useState } from 'react'
import { Icone, Semana, corDoTurno } from '../pecas'
import { type SemanaDoPeriodo, porSemana } from '../tempo'
import type { PropsDaVisao } from './Escala'
import { Individual } from './Individual'

type Ordem = 'nome' | 'trabalho' | 'domingos' | 'noites'

/** A equipe lado a lado e o calendário de uma pessoa, do jeito que se entrega a ela. */
export function PorPessoa({ plano, dias, turnos, pessoas, conferencia, horas, minutos, trocar, pessoa, escolherPessoa, semanas: doPeriodo }: PropsDaVisao & { semanas: SemanaDoPeriodo[] }) {
  const [ordem, setOrdem] = useState<Ordem>('nome')
  const atribuicoes = plano.resultado!.atribuicoes
  const numeros = conferencia?.pessoas
  const lista = pessoas.toSorted((a, b) =>
    ordem === 'nome'
      ? a.nome.localeCompare(b.nome)
      : ordem === 'trabalho'
        ? minutos(b.id, dias) - minutos(a.id, dias)
        : (numeros?.[b.id]?.[ordem] ?? 0) - (numeros?.[a.id]?.[ordem] ?? 0),
  )
  const atual = lista.find((p) => p.id === pessoa) ?? lista[0]!
  const semanas = porSemana(dias)
  const cores = (id: string, semana: (string | null)[]) => semana.map((d) => (d && atribuicoes[id]?.[d] ? corDoTurno(plano, atribuicoes[id]![d]!.turno) : null))
  const problemas = conferencia?.violacoes.filter((v) => v.pessoa === atual.id) ?? []

  return (
    <div className="por-pessoa">
      <select className="so-estreito" aria-label="Pessoa" value={atual.id} onChange={(e) => escolherPessoa(e.target.value)}>
        {lista.map((p) => (
          <option key={p.id} value={p.id}>
            {p.nome}
          </option>
        ))}
      </select>
      <div className="equipe">
        <label className="ordem">
          Ordenar por{' '}
          <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>
            <option value="nome">nome</option>
            <option value="trabalho">mais horas</option>
            <option value="domingos">mais domingos</option>
            <option value="noites">mais noites</option>
          </select>
        </label>
        <ul>
          {lista.map((p) => {
            const x = numeros?.[p.id]
            const medida = !x ? '' : ordem === 'domingos' ? `${x.domingos} dom.` : ordem === 'noites' ? `${x.noites} noites` : horas(p.id)
            return (
              <li key={p.id}>
                <button aria-current={p.id === atual.id} onClick={() => escolherPessoa(p.id)}>
                  <span>
                    {p.nome}
                    <small>{p.funcoes.join(', ')}</small>
                  </span>
                  <span className={semanas.length > 2 ? 'tiras finas' : 'tiras'}>
                    {semanas.map((s, i) => (
                      <Semana key={i} dias={cores(p.id, s)} />
                    ))}
                  </span>
                  <span className="num">{medida}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <Individual plano={plano} pessoa={atual} dias={dias} turnos={turnos} semanas={doPeriodo} numeros={numeros?.[atual.id]} minutos={(s) => minutos(atual.id, s)} trocar={(ancora, d) => trocar(ancora, atual.id, d)}>
        {problemas.length > 0 && (
          <ul className="avisos">
            {problemas.map((v, i) => (
              <li className="critica" key={i}>
                <Icone nome="alerta" /> {v.regra}: {v.detalhe}
              </li>
            ))}
          </ul>
        )}
      </Individual>
    </div>
  )
}
