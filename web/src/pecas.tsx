/** Peças usadas em mais de uma tela. */
import { Fragment, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Plano } from './tipos'

const CAMINHOS = {
  alerta: 'M8 1.8 15 14H1zM8 6.2v3.6M8 11.6v.6',
  certo: 'm2.5 8.5 3.5 3.5 7.5-8',
  cadeado: 'M4 7h8v6.5H4zM5.5 7V5a2.5 2.5 0 0 1 5 0v2',
  fechar: 'm3.5 3.5 9 9m0-9-9 9',
  baixo: 'm4 6 4 4 4-4',
  antes: 'm10 3.5-4.5 4.5L10 12.5',
  depois: 'M6 3.5 10.5 8 6 12.5',
  mais: 'M8 3v10M3 8h10',
  desfazer: 'M6 2.5 2.5 6 6 9.5M2.5 6H9a3.75 3.75 0 0 1 0 7.5H6.5',
  refazer: 'M10 2.5 13.5 6 10 9.5M13.5 6H7a3.75 3.75 0 0 0 0 7.5h2.5',
  baixar: 'M8 2.5V10M4.8 7 8 10.2 11.2 7M3 13.5h10',
  imprimir: 'M4.5 6V2.5h7V6M4.5 11.5h-2V6h11v5.5h-2M4.5 9.5h7v4h-7z',
  enviar: 'M8 10.5V2.8M4.8 5.8 8 2.6l3.2 3.2M3 9.5v4h10v-4',
  copiar: 'M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z',
  lapis: 'M3 13l.6-2.9 6.9-6.9a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2L5.9 12.4zM9.3 4.4l2.3 2.3',
  lixo: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5 5 13h6l.5-8.5',
}

export function Icone({ nome }: { nome: keyof typeof CAMINHOS }) {
  return (
    <svg className="icone" viewBox="0 0 16 16" aria-hidden="true">
      <path d={CAMINHOS[nome]} />
    </svg>
  )
}

/** Cinco dias cheios e dois vazios: a marca, e também o resumo da semana de cada pessoa. */
export function Semana({ dias, rotulo }: { dias: (string | null)[]; rotulo?: string }) {
  return (
    <span className="semana" role={rotulo ? 'img' : undefined} aria-label={rotulo} aria-hidden={rotulo ? undefined : true}>
      {dias.map((cor, i) => (
        <i key={i} className={cor ? 'cheio' : ''} style={cor && cor !== 'marca' ? { background: cor } : undefined} />
      ))}
    </span>
  )
}

/** A cor do turno segue a posição dele na lista. O horário vai sempre escrito junto. */
export const corDoTurno = (p: Plano, id: string) => `var(--t${(Math.max(0, p.turnos.findIndex((t) => t.id === id)) % 8) + 1})`

/** Superfície presa a um elemento. Fecha com Esc ou clique fora e devolve o foco. No celular vira gaveta. */
export function Balao({ ancora, rotulo, fechar, children }: { ancora: HTMLElement; rotulo: string; fechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const sair = useRef(fechar)
  sair.current = fechar
  const [lugar, setLugar] = useState<{ left: number; top: number }>()

  useLayoutEffect(() => {
    const caixa = ref.current!
    const posicionar = () => {
      const a = ancora.getBoundingClientRect()
      const { offsetWidth: l, offsetHeight: h } = caixa
      const abaixo = a.bottom + 6 + h <= innerHeight - 8
      setLugar({
        left: Math.max(8, Math.min(a.left, innerWidth - l - 8)),
        top: abaixo ? a.bottom + 6 : Math.max(8, a.top - h - 6),
      })
    }
    posicionar()
    const observador = new ResizeObserver(posicionar)
    observador.observe(caixa)
    return () => observador.disconnect()
  }, [ancora])

  useEffect(() => {
    ancora.dataset.aberto = ''
    ref.current?.focus()
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && sair.current()
    const fora = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !ancora.contains(e.target as Node)) sair.current()
    }
    addEventListener('keydown', tecla)
    addEventListener('pointerdown', fora)
    return () => {
      removeEventListener('keydown', tecla)
      removeEventListener('pointerdown', fora)
      delete ancora.dataset.aberto
      if (ancora.isConnected) ancora.focus({ preventScroll: true })
    }
  }, [ancora])

  return (
    <div ref={ref} className="balao" role="dialog" aria-label={rotulo} tabIndex={-1} style={lugar ?? { opacity: 0 }}>
      {children}
    </div>
  )
}

export function Janela({ titulo, fechar, classe = '', children }: { titulo: string; fechar: () => void; classe?: string; children: ReactNode }) {
  const ref: RefObject<HTMLDialogElement | null> = useRef(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`janela ${classe}`}
      aria-label={titulo}
      onClose={fechar}
      onPointerDown={(e) => e.target === ref.current && ref.current.close()}
    >
      <div className="janela-dentro">
        <header>
          <h2>{titulo}</h2>
          <button type="button" className="so-icone" aria-label="Fechar" onClick={() => ref.current?.close()}>
            <Icone nome="fechar" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Campo({ rotulo, ajuda, erro, children }: { rotulo: string; ajuda?: string; erro?: string; children: ReactNode }) {
  return (
    <label className="campo">
      <span className="rotulo">{rotulo}</span>
      {children}
      {erro ? <span className="erro">{erro}</span> : ajuda && <span className="ajuda">{ajuda}</span>}
    </label>
  )
}

/** Conjunto de opções que ligam e desligam. */
export function Marcas<T extends string>({ opcoes, valor, mudar, rotulo }: { opcoes: { id: T; nome: string }[]; valor: T[]; mudar: (v: T[]) => void; rotulo: string }) {
  return (
    <div className="marcas" role="group" aria-label={rotulo}>
      {opcoes.map((o) => {
        const ligada = valor.includes(o.id)
        return (
          <button key={o.id} type="button" aria-pressed={ligada} onClick={() => mudar(ligada ? valor.filter((v) => v !== o.id) : [...valor, o.id])}>
            {o.nome}
          </button>
        )
      })}
    </div>
  )
}

/** Número com digitação livre: só grava quando o que está escrito vale. */
export function Numero({ valor, mudar, min, max, rotulo, passo = 1, className }: { valor: number; mudar: (n: number) => void; min: number; max: number; rotulo?: string; passo?: number; className?: string }) {
  const [texto, setTexto] = useState(String(valor))
  useEffect(() => setTexto((t) => (Number(t) === valor && t !== '' ? t : String(valor))), [valor])
  return (
    <input
      type="number"
      inputMode={passo < 1 ? 'decimal' : 'numeric'}
      className={className}
      aria-label={rotulo}
      min={min}
      max={max}
      step={passo}
      value={texto}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setTexto(e.target.value)
        const n = e.target.valueAsNumber
        if (!Number.isNaN(n) && n >= min && n <= max && (passo < 1 || Number.isInteger(n))) mudar(n)
      }}
      onBlur={() => setTexto(String(valor))}
    />
  )
}

interface Item {
  id: string
  nome: string
  conta?: number
  alerta?: string
  /** Título acima do primeiro item de cada grupo. */
  grupo?: string
}

/** Dentro de um pop-up: as partes ao lado, uma aberta por vez. Troca a rolagem por um clique. */
export function Divisao({ itens, atual, escolher, rotulo, pe, children }: { itens: Item[]; atual: string; escolher: (id: string) => void; rotulo: string; pe?: ReactNode; children: ReactNode }) {
  return (
    <div className="divisao">
      <div className="divisao-lado">
        <div className="divisao-itens" role="group" aria-label={rotulo}>
          {itens.map((i, n) => (
            <Fragment key={i.id}>
              {i.grupo && i.grupo !== itens[n - 1]?.grupo && <h3>{i.grupo}</h3>}
              <button aria-current={i.id === atual} onClick={() => escolher(i.id)}>
                <span>{i.nome}</span>
                {i.alerta && (
                  <span className="alerta-item" role="img" aria-label={i.alerta} title={i.alerta}>
                    <Icone nome="alerta" />
                  </span>
                )}
                {i.conta !== undefined && <small>{i.conta}</small>}
              </button>
            </Fragment>
          ))}
        </div>
        {pe}
      </div>
      <div className="divisao-dentro">{children}</div>
    </div>
  )
}
