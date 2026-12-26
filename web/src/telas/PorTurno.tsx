import { feriado } from '../historico'
import { Icone, corDoTurno } from '../pecas'
import { DIAS_CURTOS, abreSemana, curta, diaDaSemana, fimDeSemana, indiceDaSemana, minutos, porSemana } from '../tempo'
import type { PropsDaVisao } from './Escala'

/** Uma linha por turno e função: quem está em cada dia, e onde falta gente. */
export function PorTurno({ plano, dias, conferencia, trocar, cobrir, escolherDia, funcao, escolhidas }: PropsDaVisao) {
  const atribuicoes = plano.resultado!.atribuicoes
  const nele = (id: string, d: string, turno: string, f: string) => {
    const x = atribuicoes[id]?.[d]
    return x?.turno === turno && x.funcao === f
  }
  const linhas = plano.turnos
    .toSorted((a, b) => minutos(a.inicio) - minutos(b.inicio))
    .flatMap((t) => plano.funcoes.filter((f) => !funcao || f === funcao).map((f) => ({ t, f, semana: plano.necessidade[f]?.[t.id] })))
    // Um turno que ninguém pediu também aparece, se alguém foi posto nele à mão.
    .filter(({ t, f, semana }) => semana?.some(Boolean) || plano.pessoas.some((p) => dias.some((d) => nele(p.id, d, t.id, f))))
  const faltas = new Map(conferencia?.faltas.map((x) => [`${x.data} ${x.turno} ${x.funcao}`, x.faltam]))
  // Com pessoas escolhidas, só os turnos em que elas estão. A conta de cada turno continua sendo da equipe toda.
  const visiveis = escolhidas.size ? linhas.filter(({ t, f }) => dias.some((d) => [...escolhidas].some((id) => nele(id, d, t.id, f)))) : linhas
  const classe = (d: string, i: number) => [fimDeSemana(d) ? 'fds' : '', abreSemana(dias, i) ? 'nova-semana' : ''].join(' ')

  const tabela = (dias: string[], chave?: string) => (
    <div className={chave ? 'rolagem so-papel' : dias.length > 14 ? 'rolagem so-tela' : 'rolagem'} key={chave}>
      <table className="escala por-turno" style={{ '--dias': dias.length } as React.CSSProperties}>
        <thead>
          <tr>
            <th>Turno</th>
            {dias.map((d, i) => (
              <th key={d} className={`${classe(d, i)}${feriado(plano, d) ? ' feriado' : ''}`}>
                <button onClick={() => escolherDia(d)} title={feriado(plano, d) ? `Feriado: ${feriado(plano, d)}` : 'Ver este dia hora a hora'}>
                  {DIAS_CURTOS[diaDaSemana(d)]}
                  <br />
                  {curta(d)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visiveis.map(({ t, f, semana }) => (
            <tr key={t.id + f}>
              <th scope="row">
                <span className="com-cor" style={{ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties}>
                  {t.nome}
                  <small>{f}</small>
                  <small>
                    {t.inicio}–{t.fim}
                  </small>
                </span>
              </th>
              {dias.map((d, i) => {
                const pede = plano.dias_fechados.includes(d) ? 0 : (semana?.[indiceDaSemana(d)] ?? 0)
                const gente = plano.pessoas.filter((p) => nele(p.id, d, t.id, f))
                const faltam = faltas.get(`${d} ${t.id} ${f}`) ?? 0
                return (
                  <td key={d} className={classe(d, i)}>
                    {(pede > 0 || gente.length > 0) && (
                      <div className={faltam ? 'vaga aberta' : 'vaga'} style={{ '--cor': corDoTurno(plano, t.id) } as React.CSSProperties}>
                        <span className="de-quantos">
                          <b>{Math.min(gente.length, pede)}</b> de {pede}
                          {gente.length > pede && <small> +{gente.length - pede} reforço</small>}
                        </span>
                        {gente.filter((p) => !escolhidas.size || escolhidas.has(p.id)).map((p) => (
                          <button key={p.id} className="nome" title={p.nome} onClick={(e) => trocar(e.currentTarget, p.id, d)}>
                            {p.nome}
                          </button>
                        ))}
                        {faltam > 0 && (
                          <button className="cobrir" onClick={(e) => cobrir(e.currentTarget, d, { turno: t.id, funcao: f })}>
                            <Icone nome="alerta" /> {faltam > 1 ? `Faltam ${faltam}` : 'Falta 1'}
                          </button>
                        )}
                      </div>
                    )}
                    {!pede && !gente.length && <span className="vaga fechada">fechado</span>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  if (!visiveis.length) return <p className="fraco nada">Nenhum turno nestes dias para o que você filtrou.</p>

  // Um mês não cabe na largura da folha: no papel sai uma semana por tabela.
  if (dias.length <= 14) return tabela(dias)
  const semanas = porSemana(dias).map((s) => s.filter((d) => d !== null))
  return (
    <>
      {tabela(dias)}
      {semanas.map((s) => tabela(s, s[0]))}
    </>
  )
}
