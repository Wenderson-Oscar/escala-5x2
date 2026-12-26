import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { esvaziarNavegador } from '../guarda'
import { Campo, Divisao, Icone } from '../pecas'
import { modeloDaEquipe } from '../plano'
import type { ContaDaLista, ConviteAberto, Plano, Sessao } from '../tipos'

interface Props {
  sessao: Sessao
  /** O que está aberto. Nenhum, quando ainda não há plano. */
  plano: Plano | null
  planos: Plano[]
  parte: string
  /** Um convite aponta para a equipe: ela precisa estar no banco antes. */
  salvar: () => Promise<void>
  trocarSessao: () => void
}

type Lista = Awaited<ReturnType<typeof api.contas>>
const soAqui = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

/** Quem entra e o que cada um vê. */
export function Contas({ sessao, plano, planos, parte, salvar, trocarSessao }: Props) {
  const [lista, setLista] = useState<Lista | null>(null)
  const [erro, setErro] = useState('')
  const [link, setLink] = useState<{ de: string; nome: string; url: string; dias: number } | null>(null)
  const [nome, setNome] = useState('')
  const [apagando, setApagando] = useState<string | null>(null)
  const [mudando, setMudando] = useState<string | null>(null)
  const eu = sessao.eu!
  const falhou = useCallback((e: unknown) => setErro(e instanceof Error ? e.message : String(e)), [])
  const buscar = useCallback(() => api.contas().then(setLista, falhou), [falhou])
  useEffect(() => {
    buscar()
  }, [buscar])

  const convidar = async (de: string, quem: string, dados: Parameters<typeof api.convidar>[0]) => {
    setErro('')
    try {
      await salvar()
      const { chave, dias } = await api.convidar(dados)
      setLink({ de, nome: quem, url: `${location.origin}${location.pathname}#/convite/${chave}`, dias })
      await buscar()
    } catch (e) {
      falhou(e)
    }
  }
  const fazer = async (f: () => Promise<unknown>, ehEu = false) => {
    setErro('')
    setLink(null)
    try {
      if (ehEu) await salvar()
      await f()
      setApagando(null)
      setMudando(null)
      if (ehEu) trocarSessao()
      else await buscar()
    } catch (e) {
      falhou(e)
    }
  }

  const gestores = lista?.contas.filter((c) => c.papel === 'gestor') ?? []
  const colaboradores = lista?.contas.filter((c) => c.papel === 'colaborador') ?? []
  const convites = lista?.convites ?? []
  const daEquipe = plano ? planos.filter((p) => p.equipe === plano.equipe) : []
  const pessoas = daEquipe.length ? modeloDaEquipe(daEquipe).pessoas : []
  const daPessoa = <T extends { equipe: string | null; pessoa: string | null }>(de: T[], id: string) => de.find((c) => c.equipe === plano?.equipe && c.pessoa === id)
  // De quem saiu da equipe, ou de um plano apagado: ainda existe, e alguém precisa poder apagar.
  const equipes = new Set(planos.map((p) => p.equipe))
  const solta = (c: { equipe: string | null; pessoa: string | null }) => !equipes.has(c.equipe!) || (c.equipe === plano?.equipe && !pessoas.some((p) => p.id === c.pessoa))
  const deOnde = (c: { equipe: string | null }) => (equipes.has(c.equipe!) ? 'fora da equipe' : 'de um plano apagado')
  const contasSoltas = colaboradores.filter(solta)
  const convitesSoltos = convites.filter((c) => !c.conta && c.papel === 'colaborador' && solta(c))
  const convitesDeGestor = convites.filter((c) => !c.conta && c.papel === 'gestor')

  const itens = [
    { id: 'equipe', nome: 'Equipe', conta: colaboradores.filter((c) => c.equipe === plano?.equipe).length + contasSoltas.filter((c) => c.equipe !== plano?.equipe).length },
    { id: 'gestores', nome: 'Gestores', conta: gestores.length },
    { id: 'minha', nome: 'Minha conta' },
  ]
  const atual = itens.find((i) => i.id === parte)?.id ?? 'equipe'

  const cancelar = (v: ConviteAberto) => (
    <button className="discreto" title="O link que foi enviado deixa de valer" onClick={() => fazer(() => api.cancelarConvite(v.id))}>
      Cancelar o link
    </button>
  )
  const linha = (c: ContaDaLista, nome: string, resto = '') =>
    mudando === c.id ? (
      <tr key={c.id} className="mudando">
        <td colSpan={3}>
          <DadosDaConta conta={c} salvar={(dados) => fazer(() => api.mudarConta(c.id, dados))} cancelar={() => setMudando(null)} />
        </td>
      </tr>
    ) : (
      <tr key={c.id}>
        <td>{nome}</td>
        <td className="fraco">{c.login + resto}</td>
        <td>
          <div className="botoes">{c.id !== eu.id && acoes(c)}</div>
        </td>
      </tr>
    )
  const linhaDoConvite = (v: ConviteAberto, resto = '') => (
    <tr key={v.id}>
      <td>{v.nome}</td>
      <td className="fraco">link criado, ainda não entrou{resto}</td>
      <td>
        <div className="botoes">{cancelar(v)}</div>
      </td>
    </tr>
  )

  const acoes = (c: ContaDaLista) =>
    apagando === c.id ? (
      <>
        <button className="perigo" onClick={() => fazer(() => api.apagarConta(c.id))}>
          Apagar o acesso
        </button>
        <button className="discreto" onClick={() => setApagando(null)}>
          Cancelar
        </button>
      </>
    ) : (
      <>
        {convites.some((v) => v.conta === c.id) ? (
          cancelar(convites.find((v) => v.conta === c.id)!)
        ) : (
          <button className="discreto" onClick={() => convidar(c.id, c.nome, { conta: c.id })}>
            Senha nova
          </button>
        )}
        <button className="so-icone" aria-label={`Mudar o nome ou o usuário de ${c.nome}`} title="Mudar o nome ou o usuário" onClick={() => setMudando(c.id)}>
          <Icone nome="lapis" />
        </button>
        <button className="so-icone" aria-label={`Apagar o acesso de ${c.nome}`} onClick={() => setApagando(c.id)}>
          <Icone nome="lixo" />
        </button>
      </>
    )

  return (
    <Divisao
      rotulo="Partes"
      itens={itens}
      atual={atual}
      escolher={(id) => {
        setLink(null)
        setErro('')
        location.hash = `/contas/${id}`
      }}
      pe={
        <button className="discreto" onClick={() => api.sair().then(trocarSessao, falhou)}>
          Sair
        </button>
      }
    >
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
      {link && <Link {...link} />}
      {atual === 'equipe' && (
        <>
          <p className="fraco">Cada pessoa entra e vê só a própria escala, nos meses que você publicar. Crie o link e mande para ela.</p>
          {!plano ? (
            <p className="nada">Ainda não há nenhum plano. Crie um, coloque as pessoas e depois volte aqui.</p>
          ) : (
            !pessoas.length && (
              <p className="nada">
                A equipe de {plano.nome} ainda está vazia. <a href="#/pessoas">Adicionar pessoas</a>
              </p>
            )
          )}
          {pessoas.length + contasSoltas.length + convitesSoltos.length > 0 && (
            <table className="lista estatica contas">
              <tbody>
                {pessoas.map((p) => {
                  const c = daPessoa(colaboradores, p.id)
                  if (c) return linha(c, p.nome)
                  const v = daPessoa(convites, p.id)
                  return (
                    <tr key={p.id}>
                      <td>{p.nome}</td>
                      <td className="fraco">{v ? 'link criado, ainda não entrou' : ''}</td>
                      <td>
                        <div className="botoes">
                          {v && cancelar(v)}
                          <button onClick={() => convidar(p.id, p.nome, { papel: 'colaborador', nome: p.nome, equipe: plano!.equipe, pessoa: p.id })}>{v ? 'Outro link' : 'Criar link'}</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {contasSoltas.map((c) => linha(c, c.nome, `, ${deOnde(c)}`))}
                {convitesSoltos.map((v) => linhaDoConvite(v, `, ${deOnde(v)}`))}
              </tbody>
            </table>
          )}
        </>
      )}
      {atual === 'gestores' && (
        <>
          <p className="fraco">Um gestor vê e muda tudo: equipes, regras, escalas e acessos.</p>
          <table className="lista estatica contas">
            <tbody>
              {gestores.map((c) => linha(c, c.nome + (c.id === eu.id ? ' (você)' : '')))}
              {convitesDeGestor.map((v) => linhaDoConvite(v))}
            </tbody>
          </table>
          <form
            className="linha-nova"
            onSubmit={(e) => {
              e.preventDefault()
              convidar('gestor', nome.trim(), { papel: 'gestor', nome: nome.trim() }).then(() => setNome(''))
            }}
          >
            <input aria-label="Nome do novo gestor" placeholder="Nome do novo gestor" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
            <button disabled={!nome.trim()}>Criar link</button>
          </form>
        </>
      )}
      {atual === 'minha' && (
        <div className="formulario">
          <DadosDaConta conta={eu} salvar={(dados) => fazer(() => api.mudarConta(eu.id, dados), true)} />
          <TrocarSenha />
          <div className="campo">
            <span className="rotulo">Cópia de segurança</span>
            <a className="botao" href="/api/copia-do-banco" download>
              <Icone nome="baixar" /> Baixar tudo num arquivo
            </a>
            <span className="ajuda">Equipes, escalas e contas. Guarde fora do servidor, num lugar seguro.</span>
          </div>
          {lista &&
            (gestores.length > 1 ? (
              <div className="campo">
                <span className="rotulo">Apagar a minha conta</span>
                <span className="ajuda">Os planos ficam com os outros gestores. Você sai na hora.</span>
                {apagando === eu.id ? (
                  <div className="botoes">
                    <button className="perigo" onClick={() => fazer(() => api.apagarConta(eu.id), true)}>
                      Apagar a minha conta
                    </button>
                    <button className="discreto" onClick={() => setApagando(null)}>
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button className="apaga" onClick={() => setApagando(eu.id)}>
                    <Icone nome="lixo" /> Apagar a minha conta
                  </button>
                )}
              </div>
            ) : (
              <ApagarTudo
                apagar={async (senha) => {
                  await api.apagarTudo(senha)
                  esvaziarNavegador()
                  location.hash = '/escala'
                  trocarSessao()
                }}
              />
            ))}
        </div>
      )}
    </Divisao>
  )
}

function Link({ nome, url, dias }: { nome: string; url: string; dias: number }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="link-criado" role="status">
      <b>Link de {nome}</b>
      <div className="linha-nova">
        <input readOnly aria-label={`Link de ${nome}`} value={url} onFocus={(e) => e.target.select()} />
        <button
          className="principal"
          onClick={() =>
            navigator.clipboard?.writeText(url).then(
              () => setCopiado(true),
              () => {},
            )
          }
        >
          <Icone nome={copiado ? 'certo' : 'copiar'} /> {copiado ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <small>
        Vale {dias} dias e uma vez só. Quem tiver o link entra como {nome}: mande só para essa pessoa.
      </small>
      {soAqui && <small className="critica">Este endereço só abre neste computador. Para outra pessoa entrar, hospede o programa ou abra pelo endereço dele na rede.</small>}
    </div>
  )
}

/** O nome e o usuário de uma conta. */
function DadosDaConta({ conta, salvar, cancelar }: { conta: Pick<ContaDaLista, 'nome' | 'login'>; salvar: (dados: { nome: string; login: string }) => void; cancelar?: () => void }) {
  const [nome, setNome] = useState(conta.nome)
  const [login, setLogin] = useState(conta.login)
  const igual = nome.trim() === conta.nome && login.trim() === conta.login
  return (
    <form
      className="formulario"
      onSubmit={(e) => {
        e.preventDefault()
        salvar({ nome: nome.trim(), login: login.trim() })
      }}
    >
      <div className="lado-a-lado">
        <Campo rotulo="Nome">
          <input required maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo rotulo="Usuário">
          <input required minLength={3} maxLength={120} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} />
        </Campo>
      </div>
      <div className="botoes">
        <button disabled={igual || !nome.trim()}>Salvar</button>
        {cancelar && (
          <button type="button" className="discreto" onClick={cancelar}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  )
}

/** Quem é o único gestor não pode só sumir: a conta sai junto com tudo o que ela guarda. */
function ApagarTudo({ apagar }: { apagar: (senha: string) => Promise<unknown> }) {
  const [aberto, setAberto] = useState(false)
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  return (
    <form
      className="campo"
      onSubmit={(e) => {
        e.preventDefault()
        apagar(senha).catch((x: Error) => setErro(x.message))
      }}
    >
      <span className="rotulo">Apagar a conta e todos os dados</span>
      <span className="ajuda">Apaga do servidor todos os planos, escalas, acessos e a sua conta. Não tem volta: baixe a cópia antes, se quiser guardar.</span>
      {aberto ? (
        <>
          <input type="password" required autoFocus aria-label="Sua senha, para confirmar" placeholder="Sua senha, para confirmar" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
          {erro && (
            <span className="erro" role="alert">
              {erro}
            </span>
          )}
          <div className="botoes">
            <button className="perigo">Apagar tudo</button>
            <button type="button" className="discreto" onClick={() => setAberto(false)}>
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="apaga" onClick={() => setAberto(true)}>
          <Icone nome="lixo" /> Apagar tudo
        </button>
      )}
    </form>
  )
}

export function TrocarSenha() {
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [recado, setRecado] = useState<{ erro: boolean; texto: string } | null>(null)
  return (
    <form
      className="formulario"
      onSubmit={(e) => {
        e.preventDefault()
        api.trocarSenha(atual, nova).then(
          () => {
            setRecado({ erro: false, texto: 'Senha trocada. Os outros aparelhos saíram da conta.' })
            setAtual('')
            setNova('')
          },
          (x: Error) => setRecado({ erro: true, texto: x.message }),
        )
      }}
    >
      <div className="lado-a-lado">
        <Campo rotulo="Senha atual">
          <input type="password" required autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} />
        </Campo>
        <Campo rotulo="Senha nova" ajuda="Pelo menos 8 caracteres.">
          <input type="password" required minLength={8} maxLength={200} autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} />
        </Campo>
      </div>
      {recado && (
        <p role="status" className={recado.erro ? 'erro' : 'boa'}>
          {recado.texto}
        </p>
      )}
      <div className="botoes">
        <button>Trocar a senha</button>
      </div>
    </form>
  )
}
