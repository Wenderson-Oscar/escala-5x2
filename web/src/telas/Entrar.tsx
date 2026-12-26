import { type ReactNode, useEffect, useState } from 'react'
import { api } from '../api'
import { Cofre, abertaPorUltimo } from '../guarda'
import { Campo, Semana } from '../pecas'
import { doExemploAinda, maisPerto } from '../plano'
import type { Eu, Plano } from '../tipos'

/** Envia uma vez só, mostra o erro embaixo e devolve o botão. */
function useEnvio(fazer: () => Promise<unknown>) {
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    setErro('')
    setEnviando(true)
    try {
      await fazer()
    } catch (x) {
      setErro(x instanceof Error ? x.message : String(x))
      setEnviando(false)
    }
  }
  return { erro, enviando, enviar }
}

const Erro = ({ texto }: { texto: string }) => (
  <p className="erro" role="alert">
    {texto}
  </p>
)

/** A moldura das páginas de quem ainda não entrou. */
export function Fora({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="fora">
      <div className="fora-marca">
        <Semana dias={['marca', 'marca', 'marca', 'marca', 'marca', null, null]} />
        <b>Escala 5x2</b>
      </div>
      <main>
        <h1>{titulo}</h1>
        {children}
      </main>
    </div>
  )
}

function Senha({ valor, mudar, nova }: { valor: string; mudar: (s: string) => void; nova?: boolean }) {
  return (
    <Campo rotulo="Senha" ajuda={nova ? 'Pelo menos 8 caracteres.' : undefined}>
      <input type="password" required minLength={nova ? 8 : undefined} maxLength={200} autoComplete={nova ? 'new-password' : 'current-password'} value={valor} onChange={(e) => mudar(e.target.value)} />
    </Campo>
  )
}

function Usuario({ valor, mudar, novo }: { valor: string; mudar: (s: string) => void; novo?: boolean }) {
  return (
    <Campo rotulo="Usuário" ajuda={novo ? 'Um nome sem espaço ou o e-mail. É com ele que se entra.' : undefined}>
      <input required minLength={novo ? 3 : undefined} maxLength={120} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" value={valor} onChange={(e) => mudar(e.target.value)} />
    </Campo>
  )
}

export function Entrar({ pronto }: { pronto: () => void }) {
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const { erro, enviando, enviar } = useEnvio(() => api.entrar(login, senha).then(pronto))
  return (
    <Fora titulo="Entrar">
      <form className="formulario" onSubmit={enviar}>
        <Usuario valor={login} mudar={setLogin} />
        <Senha valor={senha} mudar={setSenha} />
        {erro && <Erro texto={erro} />}
        <button className="principal" disabled={enviando}>
          Entrar
        </button>
      </form>
      <p className="ajuda">Não tem conta ou esqueceu a senha? Peça um link a quem faz a escala.</p>
    </Fora>
  )
}

/** Quem recebeu um link: escolhe usuário e senha, ou só outra senha. */
export function Convite({ chave, pronto }: { chave: string; pronto: () => void }) {
  const [convite, setConvite] = useState<{ nome: string; papel: Eu['papel']; login: string | null } | null>(null)
  const [recusa, setRecusa] = useState('')
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const { erro, enviando, enviar } = useEnvio(() => api.aceitar(chave, convite?.login ?? login, senha).then(pronto))
  useEffect(() => {
    api.convite(chave).then(setConvite, (e: Error) => setRecusa(e.message))
  }, [chave])
  if (recusa)
    return (
      <Fora titulo="Este link não vale mais">
        <p>{recusa}</p>
        <a className="botao" href="#/">
          Ir para a entrada
        </a>
      </Fora>
    )
  if (!convite) return <Fora titulo="Abrindo o convite…">{null}</Fora>
  const deSenha = convite.login !== null
  return (
    <Fora titulo={deSenha ? 'Escolha a senha nova' : convite.nome ? `Olá, ${convite.nome.split(' ')[0]}` : 'Criar a sua conta'}>
      {!deSenha && <p>{convite.papel === 'gestor' ? 'Você foi convidado para montar as escalas desta equipe.' : 'Escolha como você vai entrar para ver a sua escala.'}</p>}
      <form className="formulario" onSubmit={enviar}>
        {deSenha ? (
          <p>
            Usuário: <b>{convite.login}</b>
          </p>
        ) : (
          <Usuario novo valor={login} mudar={setLogin} />
        )}
        <Senha nova valor={senha} mudar={setSenha} />
        {erro && <Erro texto={erro} />}
        <button className="principal" disabled={enviando}>
          {deSenha ? 'Trocar a senha e entrar' : 'Criar conta e entrar'}
        </button>
      </form>
    </Fora>
  )
}

/** A primeira conta do servidor. Leva os planos deste navegador para o banco. */
export function CriarConta({ planos, pronto }: { planos: Plano[]; pronto: () => void }) {
  const equipes = [...new Set(planos.map((p) => p.equipe))].map((id) => planos.filter((p) => p.equipe === id))
  // Do exemplo, nada vai sozinho: a conta só começa com o que a pessoa fez.
  const [levar, setLevar] = useState(() => new Set(equipes.filter((e) => !doExemploAinda(e)).map((e) => e[0]!.equipe)))
  const [nome, setNome] = useState('')
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const { erro, enviando, enviar } = useEnvio(async () => {
    await api.contaInicial({ nome: nome.trim(), login, senha })
    const cofre = new Cofre()
    await cofre.ler()
    const vao = planos.filter((p) => levar.has(p.equipe))
    if (vao.length) await cofre.gravar(vao)
    location.hash = '/escala'
    pronto()
  })
  return (
    <form onSubmit={enviar}>
      <p className="fraco">A sua conta é a do gestor. Os planos passam a ficar no servidor, e quem abrir este endereço vai precisar entrar. Depois você dá a cada pessoa um acesso só à escala dela.</p>
      <Campo rotulo="Seu nome">
        <input required maxLength={120} autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      <Usuario novo valor={login} mudar={setLogin} />
      <Senha nova valor={senha} mudar={setSenha} />
      {equipes.length > 0 && (
        <fieldset className="escolhas">
          <legend>Levar para a conta</legend>
          {equipes.map((e) => {
            const { equipe, nome } = e[0]!
            return (
              <label key={equipe}>
                <input
                  type="checkbox"
                  checked={levar.has(equipe)}
                  onChange={(x) => {
                    const novo = new Set(levar)
                    if (x.target.checked) novo.add(equipe)
                    else novo.delete(equipe)
                    setLevar(novo)
                  }}
                />
                <span>
                  {nome}
                  <small>{doExemploAinda(e) ? 'Exemplo, com pessoas fictícias' : e.length > 1 ? `${e.length} períodos` : '1 período'}</small>
                </span>
              </label>
            )
          })}
        </fieldset>
      )}
      {!levar.size && <p className="ajuda">A conta começa vazia, sem nenhum plano.</p>}
      {erro && <Erro texto={erro} />}
      <footer>
        <button className="principal" disabled={enviando}>
          {enviando ? 'Criando…' : 'Criar conta'}
        </button>
      </footer>
    </form>
  )
}

/** O que o banco tem, e mais nada. */
export async function abrirCofre() {
  const cofre = new Cofre()
  const planos = await cofre.ler()
  const aberta = abertaPorUltimo()
  return { cofre, inicial: { planos, atual: planos.some((p) => p.id === aberta) ? aberta! : (maisPerto(planos)?.id ?? '') } }
}
