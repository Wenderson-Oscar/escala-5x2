import { useEffect, useRef, useState } from 'react'
import { Balao, Icone, Marcas } from '../pecas'
import { DIAS, DIAS_CURTOS, DIAS_LONGOS, type SemanaDoPeriodo, diaDaSemana, segundaDe } from '../tempo'
import type { Dia, Plano } from '../tipos'

/** O que a escala mostra. Vale nas quatro visões e não muda a escala. */
export interface Filtro {
  /** A segunda-feira da semana, para valer também ao passar de um mês para o outro. */
  semana: string | null
  dias: Dia[]
  pessoas: string[]
  funcao: string
}
export const SEM_FILTRO: Filtro = { semana: null, dias: [], pessoas: [], funcao: '' }

/** Só o que ainda existe neste plano: a pessoa pode ter saído, e a semana pode ser de outro mês. */
export function filtroValido(f: Filtro, plano: Plano, semanas: SemanaDoPeriodo[]): Filtro {
  return {
    semana: semanas.length > 1 && semanas.some((s) => s.segunda === f.semana) ? f.semana : null,
    dias: f.dias,
    pessoas: f.pessoas.filter((id) => plano.pessoas.some((p) => p.id === id)),
    funcao: plano.funcoes.includes(f.funcao) ? f.funcao : '',
  }
}

export const passaNoFiltro = (f: Filtro, dia: string) => (!f.semana || segundaDe(dia) === f.semana) && (!f.dias.length || f.dias.includes(diaDaSemana(dia)))
export const filtrando = (f: Filtro) => !!(f.semana || f.dias.length || f.pessoas.length || f.funcao)

const UTEIS = DIAS.slice(0, 5)
const FIM = DIAS.slice(5)
const iguais = (a: Dia[], b: Dia[]) => a.length === b.length && b.every((d) => a.includes(d))

function nomeDosDias(dias: Dia[]) {
  if (!dias.length) return 'Dias'
  if (iguais(dias, UTEIS)) return 'Segunda a sexta'
  if (iguais(dias, FIM)) return 'Fim de semana'
  if (dias.length === 1) return DIAS_LONGOS[dias[0]!][0]!.toUpperCase() + DIAS_LONGOS[dias[0]!].slice(1)
  return DIAS.filter((d) => dias.includes(d)).map((d) => DIAS_CURTOS[d]).join(', ')
}

function nomeDasPessoas(ids: string[], plano: Plano) {
  if (!ids.length) return 'Pessoas'
  return ids.length === 1 ? plano.pessoas.find((p) => p.id === ids[0])!.nome : `${ids.length} pessoas`
}

/** O filtro em uma frase, para sair escrito no papel. */
export function resumoDoFiltro(f: Filtro, plano: Plano, semanas: SemanaDoPeriodo[]) {
  const semana = semanas.find((s) => s.segunda === f.semana)
  return [
    semana && `${semana.nome}, ${semana.datas}`,
    f.dias.length && nomeDosDias(f.dias),
    f.pessoas.length && nomeDasPessoas(f.pessoas, plano),
    f.funcao,
  ]
    .filter(Boolean)
    .join(' · ')
}

interface Props {
  plano: Plano
  semanas: SemanaDoPeriodo[]
  filtro: Filtro
  filtrar: (f: Filtro) => void
  /** Passa para a semana ou o período ao lado. null quando não há para onde ir. */
  antes: { nome: string; ir: () => void } | null
  depois: { nome: string; ir: () => void } | null
}

export function Filtros({ plano, semanas, filtro, filtrar, antes, depois }: Props) {
  const [aberto, setAberto] = useState<{ qual: 'dias' | 'pessoas'; ancora: HTMLElement } | null>(null)
  const faixa = useRef<HTMLDivElement>(null)
  const mudar = (parte: Partial<Filtro>) => filtrar({ ...filtro, ...parte })
  const abrir = (qual: 'dias' | 'pessoas') => (e: React.MouseEvent<HTMLButtonElement>) => {
    const ancora = e.currentTarget
    setAberto((a) => (a?.qual === qual ? null : { qual, ancora }))
  }

  // No celular a faixa rola: a semana escolhida nunca fica escondida.
  useEffect(() => {
    faixa.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [filtro.semana, semanas])

  return (
    <div className="filtros" role="group" aria-label="Filtrar a escala">
      <div className="por-semana">
        <button className="so-icone" aria-label={antes?.nome ?? 'Não há período anterior'} title={antes?.nome} disabled={!antes} onClick={antes?.ir}>
          <Icone nome="antes" />
        </button>
        <div className="faixa-de-semanas" ref={faixa} role="group" aria-label="Semana">
          {semanas.length > 1 && (
            <button aria-pressed={!filtro.semana} onClick={() => mudar({ semana: null })}>
              {plano.mensal ? 'Mês todo' : 'Tudo'}
              <small>{semanas.length} semanas</small>
            </button>
          )}
          {semanas.map((s) => (
            <button key={s.segunda} aria-pressed={semanas.length === 1 || filtro.semana === s.segunda} onClick={() => mudar({ semana: s.segunda })}>
              <span>
                {s.nome}
                {s.quando && <i> {s.quando}</i>}
              </span>
              <small>{s.datas}</small>
            </button>
          ))}
        </div>
        <button className="so-icone" aria-label={depois?.nome ?? 'Não há próximo período'} title={depois?.nome} disabled={!depois} onClick={depois?.ir}>
          <Icone nome="depois" />
        </button>
      </div>

      <div className="recorte">
        <button aria-haspopup="dialog" aria-expanded={aberto?.qual === 'pessoas'} className={filtro.pessoas.length ? 'ligado' : ''} onClick={abrir('pessoas')}>
          <span>{nomeDasPessoas(filtro.pessoas, plano)}</span> <Icone nome="baixo" />
        </button>
        <button aria-haspopup="dialog" aria-expanded={aberto?.qual === 'dias'} className={filtro.dias.length ? 'ligado' : ''} onClick={abrir('dias')}>
          <span>{nomeDosDias(filtro.dias)}</span> <Icone nome="baixo" />
        </button>
        {plano.funcoes.length > 1 && (
          <select aria-label="Função" className={filtro.funcao ? 'ligado' : ''} value={filtro.funcao} onChange={(e) => mudar({ funcao: e.target.value })}>
            <option value="">{filtro.funcao ? 'Todas' : 'Função'}</option>
            {plano.funcoes.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        )}
        <button className="discreto" style={filtrando(filtro) ? undefined : { visibility: 'hidden' }} onClick={() => filtrar(SEM_FILTRO)}>
          Limpar
        </button>
      </div>

      {aberto && (
        <Balao key={aberto.qual} ancora={aberto.ancora} rotulo={aberto.qual === 'dias' ? 'Dias da semana' : 'Pessoas'} fechar={() => setAberto(null)}>
          {aberto.qual === 'dias' ? (
            <div className="filtro-dias">
              <Marcas rotulo="Dias da semana" opcoes={DIAS.map((d) => ({ id: d, nome: DIAS_CURTOS[d] }))} valor={filtro.dias} mudar={(dias) => mudar({ dias: dias.length === 7 ? [] : dias })} />
              <div className="atalhos">
                <button className="discreto" onClick={() => mudar({ dias: UTEIS })}>
                  Segunda a sexta
                </button>
                <button className="discreto" onClick={() => mudar({ dias: FIM })}>
                  Fim de semana
                </button>
                <button className="discreto" disabled={!filtro.dias.length} onClick={() => mudar({ dias: [] })}>
                  Todos
                </button>
              </div>
            </div>
          ) : (
            <EscolherPessoas plano={plano} escolhidas={filtro.pessoas} mudar={(pessoas) => mudar({ pessoas })} />
          )}
        </Balao>
      )}
    </div>
  )
}

const simples = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function EscolherPessoas({ plano, escolhidas, mudar }: { plano: Plano; escolhidas: string[]; mudar: (ids: string[]) => void }) {
  const [busca, setBusca] = useState('')
  const achadas = plano.pessoas.filter((p) => simples(`${p.nome} ${p.funcoes.join(' ')}`).includes(simples(busca.trim())))
  const grupos = plano.funcoes.map((f) => [f, achadas.filter((p) => p.funcoes[0] === f)] as const).filter(([, g]) => g.length)
  return (
    <div className="filtro-pessoas">
      <div className="busca">
        <input type="search" aria-label="Buscar pessoa" placeholder="Buscar pessoa ou função" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button className="discreto" disabled={!escolhidas.length} onClick={() => mudar([])}>
          Todas
        </button>
      </div>
      {!achadas.length && <p className="fraco">Ninguém com esse nome.</p>}
      {grupos.map(([f, g]) => {
        const ids = g.map((p) => p.id)
        const todas = ids.every((id) => escolhidas.includes(id))
        return (
          <fieldset key={f}>
            <legend>
              {f}
              <button className="discreto" onClick={() => mudar(todas ? escolhidas.filter((id) => !ids.includes(id)) : [...new Set([...escolhidas, ...ids])])}>
                {todas ? 'Tirar o grupo' : 'Marcar o grupo'}
              </button>
            </legend>
            {g.map((p) => (
              <label key={p.id}>
                <input type="checkbox" checked={escolhidas.includes(p.id)} onChange={(e) => mudar(e.target.checked ? [...escolhidas, p.id] : escolhidas.filter((id) => id !== p.id))} />
                {p.nome}
              </label>
            ))}
          </fieldset>
        )
      })}
    </div>
  )
}
