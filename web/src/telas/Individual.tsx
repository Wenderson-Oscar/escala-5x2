import type { ReactNode } from 'react'
import { feriado } from '../historico'
import { corDoTurno } from '../pecas'
import { DIAS, DIAS_CURTOS, type SemanaDoPeriodo, ausente, curta, diaDaSemana, duracao, impedimento, porExtenso, porSemana, segundaDe } from '../tempo'
import type { NumerosDaPessoa, Pessoa, Plano, Turno } from '../tipos'

interface Props {
  plano: Plano
  pessoa: Pessoa
  /** Os dias que aparecem. */
  dias: string[]
  turnos: Map<string, Turno>
  /** Todas as semanas do período. */
  semanas: SemanaDoPeriodo[]
  numeros?: NumerosDaPessoa
  /** Minutos trabalhados nestes dias. A posição é a da semana no período. */
  minutos: (dias: (string | null)[], semana: number) => number
  trocar?: (ancora: HTMLElement, dia: string) => void
  children?: ReactNode
}

/** O calendário de uma pessoa, do jeito que se entrega a ela. */
export function Individual({ plano, pessoa, dias, turnos, semanas, numeros: n, minutos, trocar, children }: Props) {
  const atribuicoes = plano.resultado!.atribuicoes[pessoa.id]
  const colunas = DIAS.map((d, casa) => ({ d, casa })).filter(({ d }) => dias.some((x) => diaDaSemana(x) === d))
  return (
    <div className="individual">
      <h2>
        {pessoa.nome}
        <small>{pessoa.funcoes.join(', ')}</small>
      </h2>
      {n && (
        <dl className="medidas">
          <div className="de-quando">{plano.mensal ? 'No mês todo' : 'No período todo'}</div>
          {[
            ['Horas', duracao(n.trabalho)],
            ['Dias', n.dias],
            ['Folgas', n.folgas],
            ['Domingos', n.domingos],
            ['Feriados', n.feriados],
            ['Noites', n.noites],
            ['Hora extra', duracao(n.extra)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
      <table className="mes">
        <thead>
          <tr>
            {colunas.map(({ d }) => (
              <th key={d}>{DIAS_CURTOS[d]}</th>
            ))}
          </tr>
        </thead>
        {porSemana(dias).map((s) => {
          const segunda = segundaDe(s.find(Boolean)!)
          const i = semanas.findIndex((x) => x.segunda === segunda)
          const { nome, datas, quando } = semanas[i]!
          const dela = s.filter((d) => d !== null)
          const trabalha = dela.filter((d) => atribuicoes?.[d]).length
          const folgas = dela.filter((d) => !atribuicoes?.[d] && !ausente(pessoa, d)).length
          const limite = n?.semanas[i]?.limite
          return (
            <tbody key={segunda}>
              <tr className="cabeca-da-semana">
                <th colSpan={colunas.length} scope="rowgroup">
                  <div>
                    <b>{nome}</b>
                    <span>
                      {datas}
                      {quando && `, ${quando}`}
                    </span>
                    <span className="conta-da-semana">
                      {trabalha} {trabalha === 1 ? 'dia' : 'dias'}, {folgas} {folgas === 1 ? 'folga' : 'folgas'}, <b>{duracao(minutos(s, i))}</b>
                      {!!limite && dela.length === 7 && ` de ${duracao(limite)}`}
                    </span>
                  </div>
                </th>
              </tr>
              <tr>
                {colunas.map(({ casa }) => {
                  const d = s[casa]
                  if (!d) return <td key={casa} />
                  const posto = atribuicoes?.[d]
                  const t = posto && turnos.get(posto.turno)
                  const motivo = impedimento(pessoa, d)
                  const festa = feriado(plano, d)
                  const Casa = trocar ? 'button' : 'div'
                  return (
                    <td key={d}>
                      <Casa
                        className={['celula', t ? 'cheia' : motivo ? 'fora' : ''].join(' ')}
                        style={t ? ({ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties) : undefined}
                        aria-label={`${porExtenso(d)}${festa ? `, ${festa}` : ''}: ${t ? `${t.nome}, ${t.inicio} às ${t.fim}` : (motivo ?? 'folga')}`}
                        title={festa ?? undefined}
                        onClick={trocar && ((e: React.MouseEvent<HTMLElement>) => trocar(e.currentTarget, d))}
                      >
                        <time dateTime={d}>
                          {curta(d)}
                          {festa && <em> feriado</em>}
                        </time>
                        {t ? (
                          <>
                            <b>{t.nome}</b>
                            <span className="horario">
                              <span>{t.inicio}</span>
                              <span className="ate">{t.fim}</span>
                            </span>
                            {pessoa.funcoes.length > 1 && <small>{posto.funcao}</small>}
                          </>
                        ) : (
                          <span>{motivo ?? 'folga'}</span>
                        )}
                      </Casa>
                    </td>
                  )
                })}
              </tr>
            </tbody>
          )
        })}
      </table>
    </div>
  )
}
