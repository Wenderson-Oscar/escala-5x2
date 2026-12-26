import { useState } from 'react'
import type { Lei } from '../App'
import { Icone, Numero } from '../pecas'
import { novoId } from '../plano'
import { duracao, minutos, ultimoDia } from '../tempo'
import type { CampoDaLei, Plano, RegraDaEquipe } from '../tipos'
import type { Props as DadosDoPlano } from './Turnos'

interface Props {
  plano: Plano
  lei: Lei
  grupo: string
  mudar: (f: (p: Plano) => Plano) => void
}

/** Horas e minutos num campo só. Aceita 42, 42h30 e 42:30. */
function Horas({ valor, mudar, rotulo }: { valor: number; mudar: (min: number) => void; rotulo: string }) {
  const [texto, setTexto] = useState<string | null>(null)
  return (
    <input
      className="horas"
      aria-label={rotulo}
      inputMode="text"
      value={texto ?? duracao(valor)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setTexto(e.target.value)
        const limpo = e.target.value.trim().toLowerCase().replace('h', ':').replace(/:$/, '')
        if (/^\d{1,2}(:[0-5]?\d)?$/.test(limpo)) mudar(minutos(limpo))
      }}
      onBlur={() => setTexto(null)}
    />
  )
}

/** O limite da lei no fim do período do plano. */
const limiteDe = (p: Plano, c: CampoDaLei) => (c.limite_depois && ultimoDia(p) >= c.limite_depois.de ? c.limite_depois.limite : c.limite)

function situacao(c: CampoDaLei, limite: number | boolean | undefined, valor: number | boolean | null): 'lei' | 'folgada' | 'rigida' | null {
  if (limite === undefined) return null
  if (valor === null || valor === limite) return 'lei'
  if (typeof limite === 'boolean') return 'folgada'
  const passa = c.sentido === 'max' ? Number(valor) > limite : Number(valor) < limite
  return passa ? 'folgada' : 'rigida'
}

const valorDe = (p: Plano, lei: Lei, c: CampoDaLei) => p.regras[c.campo] ?? lei.padrao[c.campo] ?? null
export const folgada = (p: Plano, lei: Lei, grupo: string) => lei.campos.some((c) => c.grupo === grupo && situacao(c, limiteDe(p, c), valorDe(p, lei, c)) === 'folgada')
export const mudouAlguma = (p: Plano, lei: Lei) => lei.campos.some((c) => valorDe(p, lei, c) !== (lei.padrao[c.campo] ?? null))

/** Um grupo de regras com base na lei. */
export function Regras({ plano, lei, grupo, mudar }: Props) {
  const definir = (campo: string, v: number | boolean | null) => mudar((p) => ({ ...p, regras: { ...p.regras, [campo]: v } }))
  return (
    <>
      {lei.campos
        .filter((c) => c.grupo === grupo)
        .map((c) => {
          const v = valorDe(plano, lei, c)
          const s = situacao(c, limiteDe(plano, c), v)
          return (
            <div className="regra" key={c.campo}>
              <div>
                <b>{c.rotulo}</b>
                <p>
                  {c.ajuda}{' '}
                  {c.fonte && (
                    <a href={c.link} target="_blank" rel="noreferrer">
                      {c.fonte}
                    </a>
                  )}
                </p>
              </div>
              <div className="regra-valor">
                {c.tipo === 'liga' && (
                  <label className="liga">
                    <input type="checkbox" role="switch" checked={!!v} onChange={(e) => definir(c.campo, e.target.checked)} aria-label={c.rotulo} />
                    <span>{v ? 'Ligada' : 'Desligada'}</span>
                  </label>
                )}
                {c.automatico && (
                  <label className="liga">
                    <input type="checkbox" checked={v === null} onChange={(e) => definir(c.campo, e.target.checked ? null : Number(limiteDe(plano, c)))} />
                    <span>
                      Seguir a lei<small>{c.automatico}</small>
                    </span>
                  </label>
                )}
                {c.tipo === 'horas' && v !== null && <Horas rotulo={c.rotulo} valor={Number(v)} mudar={(n) => definir(c.campo, n)} />}
                {c.tipo === 'numero' && <Numero rotulo={c.rotulo} min={c.min!} max={c.max!} valor={Number(v)} mudar={(n) => definir(c.campo, n)} />}
                {s === 'folgada' && (
                  <span className="selo atencao">
                    <Icone nome="alerta" /> Abaixo da lei. Só com acordo ou convenção coletiva.
                  </span>
                )}
                {s === 'rigida' && <span className="selo">Protege mais que a lei</span>}
              </div>
            </div>
          )
        })}
      <p className="ajuda cautela">
        Regra geral, conferida em 25/12/2026. Não é parecer jurídico: a convenção coletiva pode mudar os valores, e pilotos, comissários e motoristas profissionais têm limites próprios em lei.
      </p>
    </>
  )
}

export function RegrasDaEquipe({ plano, mudar, mudarComVolta }: Pick<DadosDoPlano, 'plano' | 'mudar' | 'mudarComVolta'>) {
  const trocar = (r: RegraDaEquipe) => mudar((p) => ({ ...p, regras_da_equipe: p.regras_da_equipe.map((x) => (x.id === r.id ? r : x)) }))
  const [a, b] = plano.pessoas
  const turno = plano.turnos.at(-1)?.id
  const modelos: { nome: string; pode: boolean; criar: () => RegraDaEquipe }[] = [
    { nome: 'Duas pessoas em turnos separados', pode: !!b, criar: () => ({ tipo: 'nao_juntos', id: novoId(), pessoas: [a!.id, b!.id] }) },
    { nome: 'Limite de vezes num turno', pode: !!turno, criar: () => ({ tipo: 'maximo_no_turno', id: novoId(), turno: turno!, vezes: 3 }) },
    { nome: 'Folga depois de um turno', pode: !!turno, criar: () => ({ tipo: 'folga_depois', id: novoId(), turno: turno! }) },
  ]
  const escolhaDeTurno = (r: Extract<RegraDaEquipe, { turno: string }>) => (
    <select aria-label="Turno" value={r.turno} onChange={(e) => trocar({ ...r, turno: e.target.value })}>
      {plano.turnos.map((t) => (
        <option key={t.id} value={t.id}>
          {t.nome}
        </option>
      ))}
    </select>
  )

  return (
    <>
      {!plano.regras_da_equipe.length && <p className="fraco">Some as que só valem aqui. O cálculo respeita, e uma mudança à mão que quebre alguma é apontada.</p>}
      {plano.regras_da_equipe.map((r) => (
        <div className="frase" key={r.id}>
          <span>
            {r.tipo === 'nao_juntos' &&
              r.pessoas.map((id, i) => (
                <span key={i}>
                  {i === 1 && ' e '}
                  <select
                    aria-label={i ? 'Segunda pessoa' : 'Primeira pessoa'}
                    value={id}
                    onChange={(e) => trocar({ ...r, pessoas: r.pessoas.map((x, j) => (j === i ? e.target.value : x)) })}
                  >
                    {plano.pessoas
                      .filter((p) => p.id === id || !r.pessoas.includes(p.id))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                  </select>
                </span>
              ))}
            {r.tipo === 'nao_juntos' && ' nunca ficam no mesmo turno'}
            {r.tipo === 'maximo_no_turno' && (
              <>
                Cada pessoa faz o turno {escolhaDeTurno(r)} no máximo <Numero rotulo="Vezes por semana" min={0} max={7} valor={r.vezes} mudar={(vezes) => trocar({ ...r, vezes })} /> vezes por semana
              </>
            )}
            {r.tipo === 'folga_depois' && <>Depois do turno {escolhaDeTurno(r)}, o dia seguinte é folga ou o mesmo turno</>}
          </span>
          <button className="so-icone" aria-label="Apagar regra" onClick={() => mudarComVolta('Regra apagada', (p) => ({ ...p, regras_da_equipe: p.regras_da_equipe.filter((x) => x.id !== r.id) }))}>
            <Icone nome="lixo" />
          </button>
        </div>
      ))}
      <div className="botoes">
        {modelos.map((m) => (
          <button key={m.nome} disabled={!m.pode} onClick={() => mudar((p) => ({ ...p, regras_da_equipe: [...p.regras_da_equipe, m.criar()] }))}>
            <Icone nome="mais" /> {m.nome}
          </button>
        ))}
      </div>
    </>
  )
}
