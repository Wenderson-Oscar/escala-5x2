import { Fragment } from 'react'
import { feriado } from '../historico'
import { Icone, corDoTurno } from '../pecas'
import { pedidas } from '../plano'
import { DIAS_CURTOS, abreSemana, ausente, curta, diaDaSemana, fimDeSemana, impedimento, porExtenso } from '../tempo'
import type { Pessoa } from '../tipos'
import type { PropsDaVisao } from './Escala'

const SETAS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

function andarComSetas(e: React.KeyboardEvent<HTMLTableElement>) {
  const passo = SETAS[e.key]
  const casa = (e.target as Element).closest('td')
  if (!passo || !casa) return
  e.preventDefault()
  const linhas = [...e.currentTarget.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.grupo)')]
  const linha = linhas[linhas.indexOf(casa.parentElement as HTMLTableRowElement) + passo[0]]
  linha?.cells[casa.cellIndex + passo[1]]?.querySelector<HTMLElement>('.celula')?.focus()
}

/** Uma linha por pessoa, uma coluna por dia. */
export function Calendario({ plano, dias, turnos, pessoas, escolhidas, funcao, conferencia, horas, trocar, escolherDia, escolherPessoa }: PropsDaVisao) {
  const { atribuicoes, ajustes } = plano.resultado!
  const comProblema = new Set(conferencia?.violacoes.filter((v) => v.pessoa && v.data).map((v) => `${v.pessoa} ${v.data}`))
  const grupos = plano.funcoes.map((f) => [f, pessoas.filter((p) => p.funcoes[0] === f)] as const).filter(([, g]) => g.length)
  const classe = (d: string, i: number) => [fimDeSemana(d) ? 'fds' : '', abreSemana(dias, i) ? 'nova-semana' : ''].join(' ')

  /** No mês, a casa mostra só a entrada: a cor diz o turno, e a legenda, o horário inteiro. */
  const mes = dias.length > 14

  // A conta é da equipe toda: com pessoas escolhidas, ela não diria nada sobre as linhas da tela.
  const faltas = new Map<string, number>()
  for (const x of conferencia?.faltas ?? []) if (!funcao || x.funcao === funcao) faltas.set(x.data, (faltas.get(x.data) ?? 0) + x.faltam)

  const linha = (p: Pessoa) => {
    const livres = dias.filter((d) => !atribuicoes[p.id]?.[d])
    return (
      <tr key={p.id}>
        <th scope="row">
          <button className="nome" onClick={() => escolherPessoa(p.id)}>
            {p.nome}
          </button>
        </th>
        {dias.map((d, i) => {
          const posto = atribuicoes[p.id]?.[d]
          const t = posto && turnos.get(posto.turno)
          const motivo = impedimento(p, d)
          const ruim = comProblema.has(`${p.id} ${d}`)
          const aMao = d in (ajustes[p.id] ?? {})
          const texto = t ? `${t.nome}, ${t.inicio} às ${t.fim}` : (motivo ?? 'folga')
          const outraFuncao = posto && posto.funcao !== p.funcoes[0] ? posto.funcao : null
          return (
            <td key={d} className={classe(d, i)}>
              <button
                className={['celula', t ? 'cheia' : motivo ? 'fora' : 'folga', ruim ? 'ruim' : '', mes && outraFuncao ? 'em-outra' : ''].join(' ')}
                style={t ? ({ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties) : undefined}
                aria-label={`${p.nome}, ${porExtenso(d)}: ${texto}${ruim ? ', quebra uma regra' : ''}${aMao ? ', mudado à mão' : ''}`}
                title={outraFuncao ? `${texto} (${outraFuncao})` : texto}
                onClick={(e) => trocar(e.currentTarget, p.id, d)}
              >
                {t ? (
                  <>
                    <span>{t.inicio}</span>
                    {!mes && <span className="ate">{t.fim}</span>}
                    {dias.length <= 7 && <span className="qual-turno">{t.nome}</span>}
                    {!mes && outraFuncao && <small>{outraFuncao}</small>}
                  </>
                ) : (
                  <span>{motivo ? (mes && motivo === 'indisponível' ? 'indisp.' : motivo) : mes ? 'F' : 'folga'}</span>
                )}
                {ruim && <Icone nome="alerta" />}
                {aMao && !ruim && <Icone nome="cadeado" />}
              </button>
            </td>
          )
        })}
        <td className="num total">{horas(p.id)}</td>
        <td className="num total">{livres.filter((d) => !ausente(p, d)).length}</td>
        <td className="num total">{dias.filter((d) => diaDaSemana(d) === 'dom' && atribuicoes[p.id]?.[d]).length}</td>
      </tr>
    )
  }

  return (
    <div className="rolagem">
      <table className={mes ? 'escala calendario compacta' : 'escala calendario'} onKeyDown={andarComSetas} style={{ '--dias': dias.length } as React.CSSProperties}>
        <thead>
          <tr>
            <th>Pessoa</th>
            {dias.map((d, i) => (
              <th key={d} className={`${classe(d, i)}${feriado(plano, d) ? ' feriado' : ''}`}>
                <button onClick={() => escolherDia(d)} title={feriado(plano, d) ? `Feriado: ${feriado(plano, d)}` : 'Ver este dia hora a hora'}>
                  {DIAS_CURTOS[diaDaSemana(d)]}
                  <br />
                  {curta(d)}
                </button>
              </th>
            ))}
            <th className="num" title="Horas dos dias que estão na tela">
              Horas
            </th>
            <th className="num" title="Folgas nos dias que estão na tela. Férias e outras ausências não contam">
              Folgas
            </th>
            <th className="num" title="Domingos trabalhados nos dias que estão na tela">
              Dom.
            </th>
          </tr>
        </thead>
        <tbody>
          {grupos.map(([f, g]) => (
            <Fragment key={f}>
              {grupos.length > 1 && (
                <tr className="grupo">
                  <th colSpan={dias.length + 4}>
                    <span>{f}</span>
                  </th>
                </tr>
              )}
              {g.map(linha)}
            </Fragment>
          ))}
        </tbody>
        {!escolhidas.size && (
          <tfoot>
            <tr>
              <th scope="row">Vagas cobertas</th>
              {dias.map((d, i) => {
                const pede = pedidas(plano, d, funcao)
                const faltam = faltas.get(d) ?? 0
                return (
                  <td key={d} className={classe(d, i)}>
                    <span className={faltam ? 'conta-do-dia critica' : 'conta-do-dia'} title={pede ? `${pede - faltam} de ${pede} vagas cobertas` : 'Nenhuma vaga neste dia'}>
                      {!pede ? '–' : faltam ? `${pede - faltam}/${pede}` : pede}
                    </span>
                  </td>
                )
              })}
              <td colSpan={3} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
