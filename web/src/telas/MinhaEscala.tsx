import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { Icone, Janela, Semana } from '../pecas'
import { terminou } from '../plano'
import { calendario, hoje, nomeDoPeriodo, porExtenso, semanasDe, somar } from '../tempo'
import type { Eu, MinhaEscala as Dados, Plano } from '../tipos'
import { TrocarSenha } from './Contas'
import { Individual } from './Individual'

/** O que o colaborador vê: a própria escala, nos períodos publicados. */
export function MinhaEscala({ eu, trocarSessao }: { eu: Eu; trocarSessao: () => void }) {
  const [dados, setDados] = useState<Dados | null>(null)
  const [erro, setErro] = useState('')
  const [escolhido, setEscolhido] = useState<number | null>(null)
  const [senha, setSenha] = useState(false)

  useEffect(() => {
    const buscar = () => {
      if (document.visibilityState === 'hidden') return
      api.minhaEscala().then(
        (d) => {
          setDados(d)
          setErro('')
        },
        (e: Error) => setErro(e.message),
      )
    }
    buscar()
    // Quem deixa a página aberta vê a mudança ao voltar a ela.
    document.addEventListener('visibilitychange', buscar)
    return () => document.removeEventListener('visibilitychange', buscar)
  }, [])

  const planos = useMemo(
    () =>
      (dados?.periodos ?? []).map(
        ({ plano, atribuicoes }): Plano => ({
          ...plano,
          id: plano.inicio,
          equipe: '',
          necessidade: {},
          anterior: {},
          feriados_locais: plano.feriados.map((data) => ({ data, nome: 'Feriado' })),
          resultado: { atribuicoes, ajustes: {}, em_ordem: null, assinatura: '' },
        }),
      ),
    [dados],
  )
  const deHoje = planos.findIndex((p) => !terminou(p))
  const i = Math.min(escolhido ?? (deHoje < 0 ? planos.length - 1 : deHoje), planos.length - 1)
  const plano = planos[i]
  const pessoa = plano?.pessoas[0]
  const turnos = useMemo(() => new Map(plano?.turnos.map((t) => [t.id, t])), [plano])
  const dias = plano ? calendario(plano) : []

  return (
    <div className="app">
      <header className="topo minha">
        <span className="marca">
          <Semana dias={['marca', 'marca', 'marca', 'marca', 'marca', null, null]} />
          <b>{dados?.equipe || 'Escala 5x2'}</b>
        </span>
        <nav aria-label="Conta">
          <button onClick={() => setSenha(true)}>Trocar a senha</button>
          <button onClick={() => api.sair().then(trocarSessao, (e: Error) => setErro(e.message))}>Sair</button>
        </nav>
      </header>
      <main>
        {erro && (
          <div className="faixa critica" role="alert">
            <Icone nome="alerta" /> <span>{erro}</span>
          </div>
        )}
        {dados && !plano && (
          <section className="vazio">
            <h2>Olá, {eu.nome.split(' ')[0]}</h2>
            <p>A sua escala ainda não foi publicada. Quando for, ela aparece aqui.</p>
          </section>
        )}
        {plano && pessoa && (
          <div className="tela">
            <div className="ferramentas">
              <div className="passador">
                <button className="so-icone" aria-label="Período anterior" disabled={!i} onClick={() => setEscolhido(i - 1)}>
                  <Icone nome="antes" />
                </button>
                <b aria-live="polite">{nomeDoPeriodo(plano)}</b>
                <button className="so-icone" aria-label="Próximo período" disabled={i === planos.length - 1} onClick={() => setEscolhido(i + 1)}>
                  <Icone nome="depois" />
                </button>
              </div>
              <div className="botoes saidas">
                <button onClick={() => print()}>
                  <Icone nome="imprimir" /> <span>Imprimir</span>
                </button>
              </div>
            </div>
            <div className="corpo">
              <Individual plano={plano} pessoa={pessoa} dias={dias} turnos={turnos} semanas={semanasDe(dias)} numeros={dados!.periodos[i]!.numeros} minutos={(_, s) => dados!.periodos[i]!.numeros.semanas[s]?.trabalho ?? 0}>
                <Proximo planos={planos} />
              </Individual>
            </div>
          </div>
        )}
      </main>
      {senha && (
        <Janela titulo="Trocar a senha" fechar={() => setSenha(false)}>
          <TrocarSenha />
        </Janela>
      )}
    </div>
  )
}

/** Hoje e o próximo turno, que é o que se vem ver. */
function Proximo({ planos }: { planos: Plano[] }) {
  const turnoDo = (d: string) => {
    for (const p of planos) {
      const posto = p.resultado!.atribuicoes[p.pessoas[0]!.id]?.[d]
      if (posto) return p.turnos.find((t) => t.id === posto.turno)
    }
  }
  const agora = hoje()
  const deHoje = turnoDo(agora)
  const proximo = Array.from({ length: 45 }, (_, n) => somar(agora, n + 1)).find(turnoDo)
  if (!deHoje && !proximo) return null
  const t = proximo && turnoDo(proximo)!
  return (
    <p className="proximo">
      {deHoje && (
        <>
          Hoje, <b>{deHoje.inicio} às {deHoje.fim}</b>.{' '}
        </>
      )}
      {proximo && t && (
        <>
          {deHoje ? 'Depois' : 'Próximo turno'}: {porExtenso(proximo)}, <b>{t.inicio} às {t.fim}</b>.
        </>
      )}
    </p>
  )
}
