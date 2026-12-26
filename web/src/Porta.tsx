import { useCallback, useEffect, useState } from 'react'
import { App } from './App'
import { Erro, api } from './api'
import { type Cofre, type Guardado, lerDoNavegador } from './guarda'
import { Semana } from './pecas'
import { Convite, Entrar, abrirCofre } from './telas/Entrar'
import { MinhaEscala } from './telas/MinhaEscala'
import type { Sessao } from './tipos'

interface Aberto {
  /** Muda a cada vez que alguém entra ou sai: a tela começa do zero. */
  vez: number
  sessao: Sessao
  cofre: Cofre | null
  inicial: Guardado | null
}

const conviteNoEndereco = () => /^#\/?convite\/(.+)$/.exec(location.hash)?.[1] ?? null

/** Decide o que abrir: o programa livre, a entrada, a página do gestor ou a do colaborador. */
export function Porta() {
  const [aberto, setAberto] = useState<Aberto | null>(null)
  const [erro, setErro] = useState('')
  const [convite, setConvite] = useState(conviteNoEndereco)

  const abrir = useCallback(async () => {
    try {
      const sessao = await api.sessao()
      const doServidor = sessao.eu?.papel === 'gestor' ? await abrirCofre() : null
      setAberto((a) => ({ vez: (a?.vez ?? 0) + 1, sessao, cofre: doServidor?.cofre ?? null, inicial: doServidor?.inicial ?? lerDoNavegador() }))
      setErro('')
    } catch (e) {
      setErro(e instanceof Erro ? e.message : 'Não foi possível abrir. Recarregue a página.')
    }
  }, [])

  useEffect(() => {
    abrir()
    const mudou = () => setConvite(conviteNoEndereco())
    addEventListener('hashchange', mudou)
    return () => removeEventListener('hashchange', mudou)
  }, [abrir])

  if (convite)
    return (
      <Convite
        key={convite}
        chave={convite}
        pronto={() => {
          location.hash = '/'
          setConvite(null)
          abrir()
        }}
      />
    )
  if (!aberto)
    return (
      <div className="abrindo">
        {erro ? (
          <div role="alert">
            <p>{erro}</p>
            <button onClick={abrir}>Tentar de novo</button>
          </div>
        ) : (
          <Semana dias={Array(7).fill(null)} rotulo="Abrindo" />
        )}
      </div>
    )
  const { sessao, cofre, inicial, vez } = aberto
  if (sessao.eu?.papel === 'colaborador') return <MinhaEscala key={vez} eu={sessao.eu} trocarSessao={abrir} />
  if (sessao.contas && !sessao.primeira && !sessao.eu) return <Entrar pronto={abrir} />
  return <App key={vez} sessao={sessao} cofre={cofre} inicial={inicial} trocarSessao={abrir} />
}
