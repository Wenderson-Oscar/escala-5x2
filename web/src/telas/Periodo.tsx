import { useState } from 'react'
import { Campo, Icone } from '../pecas'
import { type Modo, type Periodo, MESES, modoDe, nomeDoPeriodo, noModo, passar, porExtenso, segundaDe, ultimoDia } from '../tempo'

const MODOS: { modo: Modo; nome: string; resumo: string }[] = [
  { modo: 'mensal', nome: 'Mensal', resumo: 'Do dia 1 ao último dia do mês' },
  { modo: 'quinzenal', nome: 'Quinzenal', resumo: '2 semanas, de segunda a domingo' },
  { modo: 'semanal', nome: 'Semanal', resumo: '1 semana, de segunda a domingo' },
]

/** O modo e, dentro dele, qual mês ou qual semana. */
export function EscolherPeriodo({ valor, mudar, pronto }: { valor: Periodo; mudar: (p: Periodo) => void; pronto?: (p: Periodo) => boolean }) {
  const modo = modoDe(valor)
  const ano = valor.inicio.slice(0, 4)
  return (
    <div className="escolher-periodo">
      <div className="modos" role="radiogroup" aria-label="Tamanho do período">
        {MODOS.map((m) => (
          <button type="button" key={m.modo} role="radio" aria-checked={modo === m.modo} onClick={() => modo !== m.modo && mudar(noModo(valor, m.modo))}>
            {m.nome}
            <small>{m.resumo}</small>
          </button>
        ))}
      </div>
      <div className="passador">
        <button type="button" className="so-icone" aria-label={modo === 'mensal' ? 'Ano anterior' : 'Período anterior'} onClick={() => mudar(passar(valor, modo === 'mensal' ? -12 : -1))}>
          <Icone nome="antes" />
        </button>
        <b aria-live="polite">{modo === 'mensal' ? ano : nomeDoPeriodo(valor)}</b>
        <button type="button" className="so-icone" aria-label={modo === 'mensal' ? 'Próximo ano' : 'Próximo período'} onClick={() => mudar(passar(valor, modo === 'mensal' ? 12 : 1))}>
          <Icone nome="depois" />
        </button>
      </div>
      {modo === 'mensal' ? (
        <div className="meses" role="group" aria-label={`Meses de ${ano}`}>
          {MESES.map((nome, i) => {
            const mes = { ...valor, inicio: `${ano}-${String(i + 1).padStart(2, '0')}-01` }
            return (
              <button type="button" key={nome} aria-pressed={mes.inicio === valor.inicio} onClick={() => mudar(mes)}>
                {nome}
                {pronto?.(mes) && <small>gerada</small>}
              </button>
            )
          })}
        </div>
      ) : (
        <Campo rotulo="Começa em" ajuda={`De ${porExtenso(valor.inicio)} a ${porExtenso(ultimoDia(valor))}. Sempre começa numa segunda-feira.`}>
          <input type="date" value={valor.inicio} required onChange={(e) => e.target.value && mudar({ ...valor, inicio: segundaDe(e.target.value) })} />
        </Campo>
      )}
    </div>
  )
}

interface Props {
  atual: Periodo
  /** O que já vem marcado ao abrir. */
  inicial: Periodo
  temEscala: boolean
  falta: string | null
  ocupado: boolean
  /** Já existe uma escala desta equipe neste período. */
  existe: (p: Periodo) => boolean
  /** O período aberto já começou: os dias que passaram podem ficar como estão. */
  comecou: boolean
  /** O período aberto está travado: abre, mas não se gera por cima. */
  preso: boolean
  usar: (p: Periodo, manter: boolean) => void
  ano: () => void
  fechar: () => void
}

export function PeriodoDaEscala({ atual, inicial, temEscala, falta, ocupado, existe, comecou, preso, usar, ano, fechar }: Props) {
  const [novo, setNovo] = useState<Periodo>(inicial)
  const mesmo = nomeDoPeriodo(novo) === nomeDoPeriodo(atual)
  const nome = nomeDoPeriodo(novo)
  const outra = !mesmo && existe(novo)
  const parado = mesmo && preso
  const [manter, setManter] = useState(true)
  return (
    <>
      <EscolherPeriodo valor={novo} mudar={setNovo} pronto={existe} />
      <p className="fraco nota-periodo">
        {parado
          ? `${nome[0]!.toUpperCase()}${nome.slice(1)} não muda enquanto estiver travado. Escolha outro período, ou destrave na tela da escala.`
          : outra
          ? 'Esta escala já foi gerada. Abra para ver ou mudar.'
          : mesmo || !temEscala
            ? falta
              ? `${falta}. Escolha o período agora e gere depois.`
              : 'Mesma equipe, turnos e regras.'
            : `Usa a mesma equipe, turnos e regras. A escala de ${nomeDoPeriodo(atual)} continua guardada.`}
      </p>
      {mesmo && comecou && !preso && (
        <label className="liga">
          <input type="checkbox" checked={manter} onChange={(e) => setManter(e.target.checked)} />
          <span>
            Manter os dias que já passaram
            <small>Só muda de amanhã em diante</small>
          </span>
        </label>
      )}
      <footer>
        <button className="discreto neutro" onClick={ano}>
          Gerar o ano inteiro
        </button>
        <button onClick={fechar}>Cancelar</button>
        <button className="principal" disabled={ocupado || parado} onClick={() => usar(novo, manter)}>
          {parado ? 'Travado' : outra ? `Abrir ${nome}` : falta ? 'Usar este período' : mesmo && temEscala ? 'Gerar de novo' : `Gerar ${nome}`}
        </button>
      </footer>
    </>
  )
}
