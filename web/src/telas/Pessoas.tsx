import { useMemo, useRef, useState } from 'react'
import { type Importacao, api } from '../api'
import { Campo, Icone, Janela, Marcas, Numero, corDoTurno } from '../pecas'
import { doExemploAinda, importarPessoas, novoId, removerPessoas, salvarPessoa } from '../plano'
import { DIAS, DIAS_CURTOS, completa, curta } from '../tempo'
import type { Diagnostico, Pessoa, Plano } from '../tipos'

interface Props {
  plano: Plano
  diagnostico: Diagnostico | null
  mudar: (f: (p: Plano) => Plano) => void
  mudarComVolta: (texto: string, f: (p: Plano) => Plano) => void
}

export function Avisos({ diagnostico, onde }: { diagnostico: Diagnostico | null; onde: 'pessoas' | 'turnos' }) {
  const avisos = diagnostico?.avisos.filter((a) => a.onde === onde) ?? []
  if (!avisos.length) return null
  return (
    <ul className="avisos">
      {avisos.map((a) => (
        <li key={a.texto} className={a.grave ? 'critica' : ''}>
          <Icone nome="alerta" /> {a.texto}
        </li>
      ))}
    </ul>
  )
}

const modeloCsv = (p: Plano) => `/api/modelo-equipe.csv?${new URLSearchParams(p.turnos.map((t) => ['turno', t.nome]))}`

const nova = (p: Plano): Pessoa => ({
  id: novoId(),
  nome: '',
  funcoes: p.funcoes.slice(0, 1),
  carga_semanal: 42,
  turnos: null,
  dias_indisponiveis: [],
  ausencias: [],
  validade_documento: null,
})

export function Pessoas({ plano, diagnostico, mudar, mudarComVolta }: Props) {
  const [busca, setBusca] = useState('')
  const [aberta, setAberta] = useState<Pessoa | null>(null)
  const [importando, setImportando] = useState(false)
  const [clicadas, setMarcadas] = useState<Set<string>>(new Set())
  const nomeDoTurno = useMemo(() => new Map(plano.turnos.map((t) => [t.id, t.nome])), [plano.turnos])
  const termo = busca.trim().toLocaleLowerCase('pt-BR')
  const lista = plano.pessoas.filter((p) => !termo || [p.nome, ...p.funcoes].some((s) => s.toLocaleLowerCase('pt-BR').includes(termo)))

  // Quem saiu da equipe não continua marcado.
  const marcadas = plano.pessoas.filter((p) => clicadas.has(p.id))
  const todas = lista.length > 0 && lista.every((p) => clicadas.has(p.id))
  const marcar = (ids: string[], sim: boolean) =>
    setMarcadas((antes) => {
      const novas = new Set(antes)
      for (const id of ids) sim ? novas.add(id) : novas.delete(id)
      return novas
    })
  const tirar = (saem: Pessoa[]) => {
    mudarComVolta(saem.length > 1 ? `${saem.length} pessoas saíram da equipe` : `${saem[0]!.nome} saiu da equipe`, (x) => removerPessoas(x, new Set(saem.map((p) => p.id))))
    setMarcadas(new Set())
  }

  /** Coluna que ninguém usa não aparece. */
  const usa = {
    dias: plano.pessoas.some((p) => p.dias_indisponiveis.length),
    ausencias: plano.pessoas.some((p) => p.ausencias.length),
    documento: plano.pessoas.some((p) => p.validade_documento),
  }

  const acoes = (
    <>
      <button className="principal" onClick={() => setAberta(nova(plano))}>
        <Icone nome="mais" /> Adicionar pessoa
      </button>
      <button onClick={() => setImportando(true)}>Importar CSV</button>
    </>
  )

  return (
    <>
      <div className="tela">
        {plano.pessoas.length === 0 ? (
          <div className="vazio">
            <h2>Quem faz parte da equipe?</h2>
            <p>Adicione uma pessoa por vez, ou traga a lista inteira de uma planilha. O modelo já vem com as colunas certas.</p>
            <div className="botoes">
              {acoes}
              <a className="botao" href={modeloCsv(plano)} download>
                Baixar modelo CSV
              </a>
            </div>
            <a href="#/ajuda/pessoas">Veja como se faz</a>
          </div>
        ) : (
          <>
            <div className="ferramentas">
              <input type="search" placeholder="Buscar por nome ou função" aria-label="Buscar pessoa" value={busca} onChange={(e) => setBusca(e.target.value)} />
              {marcadas.length ? (
                <div className="botoes">
                  <button className="discreto" onClick={() => setMarcadas(new Set())}>
                    Desmarcar
                  </button>
                  <button className="perigo" onClick={() => tirar(marcadas)}>
                    <Icone nome="lixo" /> Apagar {marcadas.length} {marcadas.length > 1 ? 'pessoas' : 'pessoa'}
                  </button>
                </div>
              ) : (
                <div className="botoes">{acoes}</div>
              )}
            </div>
            <Avisos diagnostico={diagnostico} onde="pessoas" />
            <div className="corpo">
              <table className="lista pilha equipe-lista">
                <thead>
                  <tr>
                    <th className="marcar">
                      <input type="checkbox" aria-label="Marcar todas" title="Marcar todas" checked={todas} onChange={(e) => marcar(lista.map((p) => p.id), e.target.checked)} />
                    </th>
                    <th>Nome</th>
                    <th>Função</th>
                    <th className="num">Carga por semana</th>
                    <th>Turnos</th>
                    {usa.dias && <th>Não trabalha</th>}
                    {usa.ausencias && <th>Ausências</th>}
                    {usa.documento && <th>Documento vence</th>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lista.map((p) => (
                    <tr key={p.id} onClick={() => setAberta(p)}>
                      <td className="marcar" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Marcar ${p.nome}`} checked={clicadas.has(p.id)} onChange={(e) => marcar([p.id], e.target.checked)} />
                      </td>
                      <td>
                        <button className="nome">{p.nome}</button>
                      </td>
                      <td>{p.funcoes.join(', ')}</td>
                      <td className="num">{String(p.carga_semanal).replace('.', ',')} h</td>
                      <td data-rotulo="Turnos">
                        {p.turnos ? (
                          <span className="turnos-dela">
                            {p.turnos.map((t) => (
                              <span key={t} className="ficha" style={{ '--cor': corDoTurno(plano, t) } as React.CSSProperties}>
                                {nomeDoTurno.get(t)}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="fraco">qualquer um</span>
                        )}
                      </td>
                      {usa.dias && <td data-rotulo="Não trabalha">{p.dias_indisponiveis.map((d) => DIAS_CURTOS[d]).join(', ')}</td>}
                      {usa.ausencias && <td data-rotulo="Ausências">{p.ausencias.map((a) => (a.de === a.ate ? curta(a.de) : `${curta(a.de)} a ${curta(a.ate)}`)).join(', ')}</td>}
                      {usa.documento && <td data-rotulo="Documento vence">{p.validade_documento && completa(p.validade_documento)}</td>}
                      <td className="apagar" onClick={(e) => e.stopPropagation()}>
                        <button className="so-icone" aria-label={`Apagar ${p.nome}`} title="Apagar" onClick={() => tirar([p])}>
                          <Icone nome="lixo" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!lista.length && <p className="fraco nada">Ninguém com “{busca}”.</p>}
            </div>
          </>
        )}
      </div>
      {aberta && (
        <FichaDaPessoa
          key={aberta.id}
          plano={plano}
          pessoa={aberta}
          fechar={() => setAberta(null)}
          salvar={(p) => mudar((x) => salvarPessoa(x, p))}
          remover={() => tirar([aberta])}
        />
      )}
      {importando && (
        <Importar
          plano={plano}
          fechar={() => setImportando(false)}
          importar={(lidas, trocar) => {
            const novas = [...new Set(lidas.flatMap((p) => p.funcoes))].filter((f) => !plano.funcoes.includes(f))
            const texto = `${lidas.length} ${lidas.length > 1 ? 'pessoas importadas' : 'pessoa importada'}.`
            const proximo = novas.length ? ` Agora diga, em Turnos e regras, quantas pessoas pedem: ${novas.join(', ')}.` : ''
            mudarComVolta(texto + proximo, (x) => importarPessoas(x, lidas, trocar))
          }}
        />
      )}
    </>
  )
}

function FichaDaPessoa({ plano, pessoa, salvar, remover, fechar }: { plano: Plano; pessoa: Pessoa; salvar: (p: Pessoa) => void; remover: () => void; fechar: () => void }) {
  const [p, setP] = useState(pessoa)
  const [outra, setOutra] = useState('')
  const [tentou, setTentou] = useState(false)
  const existe = plano.pessoas.some((x) => x.id === pessoa.id)
  const muda = (parte: Partial<Pessoa>) => setP((x) => ({ ...x, ...parte }))
  const funcoes = [...new Set([...plano.funcoes, ...p.funcoes])]
  const juntarFuncao = () => {
    const f = outra.trim()
    if (f && !p.funcoes.includes(f)) muda({ funcoes: [...p.funcoes, f] })
    setOutra('')
  }
  const erros = {
    nome: !p.nome.trim() ? 'Escreva o nome.' : undefined,
    funcao: !p.funcoes.length && !outra.trim() ? 'Marque ou escreva uma função.' : undefined,
    ausencia: p.ausencias.some((a) => !a.de || !a.ate || a.ate < a.de) ? 'Confira as datas: o fim vem depois do começo.' : undefined,
  }

  return (
    <Janela titulo={existe ? pessoa.nome : 'Nova pessoa'} classe="lateral" fechar={fechar}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          setTentou(true)
          if (erros.nome || erros.funcao || erros.ausencia) return
          const extra = outra.trim()
          salvar({ ...p, nome: p.nome.trim(), funcoes: extra && !p.funcoes.includes(extra) ? [...p.funcoes, extra] : p.funcoes })
          fechar()
        }}
      >
        <Campo rotulo="Nome" erro={tentou ? erros.nome : undefined}>
          <input autoFocus={!existe} value={p.nome} maxLength={80} onChange={(e) => muda({ nome: e.target.value })} />
        </Campo>
        <div className="campo">
          <span className="rotulo">Função</span>
          {funcoes.length > 0 && <Marcas rotulo="Funções" opcoes={funcoes.map((f) => ({ id: f, nome: f }))} valor={p.funcoes} mudar={(v) => muda({ funcoes: v })} />}
          <div className="outra-funcao">
            <input
              aria-label="Outra função"
              placeholder={funcoes.length ? 'Outra função' : 'Ex.: Atendimento, Motorista, Rampa'}
              value={outra}
              maxLength={80}
              onChange={(e) => setOutra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && outra.trim()) {
                  e.preventDefault()
                  juntarFuncao()
                }
              }}
            />
            <button type="button" disabled={!outra.trim()} onClick={juntarFuncao}>
              Incluir
            </button>
          </div>
          {tentou && erros.funcao ? <span className="erro">{erros.funcao}</span> : <span className="ajuda">Quem faz mais de uma pode ser escalado em qualquer uma delas.</span>}
        </div>
        <div className="lado-a-lado">
          <Campo rotulo="Carga por semana (horas)" ajuda="A do contrato.">
            <Numero valor={p.carga_semanal} min={1} max={60} passo={0.5} mudar={(n) => muda({ carga_semanal: n })} />
          </Campo>
          <Campo rotulo="Documento vence em" ajuda="CNH, certificado. Opcional.">
            <input type="date" value={p.validade_documento ?? ''} onChange={(e) => muda({ validade_documento: e.target.value || null })} />
          </Campo>
        </div>
        <div className="campo">
          <span className="rotulo">Turnos em que pode trabalhar</span>
          {plano.turnos.length ? (
            <Marcas
              rotulo="Turnos"
              opcoes={plano.turnos.map((t) => ({ id: t.id, nome: t.nome }))}
              valor={p.turnos ?? plano.turnos.map((t) => t.id)}
              mudar={(v) => muda({ turnos: v.length === plano.turnos.length || !v.length ? null : v })}
            />
          ) : (
            <span className="ajuda">Em todos. Ainda não há turnos: crie em Turnos e regras e, se precisar, volte aqui.</span>
          )}
        </div>
        <div className="campo">
          <span className="rotulo">Dias em que nunca trabalha</span>
          <Marcas rotulo="Dias" opcoes={DIAS.map((d) => ({ id: d, nome: DIAS_CURTOS[d] }))} valor={p.dias_indisponiveis} mudar={(v) => muda({ dias_indisponiveis: v })} />
        </div>
        <div className="campo">
          <span className="rotulo">Férias e ausências</span>
          {p.ausencias.map((a, i) => {
            const troca = (parte: Partial<typeof a>) => muda({ ausencias: p.ausencias.map((x, j) => (j === i ? { ...x, ...parte } : x)) })
            return (
              <div className="ausencia" key={i}>
                <input type="date" aria-label="De" value={a.de} onChange={(e) => troca({ de: e.target.value, ate: a.ate < e.target.value ? e.target.value : a.ate })} />
                <input type="date" aria-label="Até" value={a.ate} min={a.de} onChange={(e) => troca({ ate: e.target.value })} />
                <input aria-label="Motivo" placeholder="Motivo" value={a.motivo} maxLength={80} onChange={(e) => troca({ motivo: e.target.value })} />
                <button type="button" className="so-icone" aria-label="Tirar ausência" onClick={() => muda({ ausencias: p.ausencias.filter((_, j) => j !== i) })}>
                  <Icone nome="lixo" />
                </button>
              </div>
            )
          })}
          {tentou && erros.ausencia && <span className="erro">{erros.ausencia}</span>}
          <button type="button" className="discreto" onClick={() => muda({ ausencias: [...p.ausencias, { de: plano.inicio, ate: plano.inicio, motivo: 'férias' }] })}>
            <Icone nome="mais" /> Adicionar ausência
          </button>
        </div>
        <footer>
          {existe && (
            <button
              type="button"
              className="discreto"
              onClick={() => {
                remover()
                fechar()
              }}
            >
              Apagar esta pessoa
            </button>
          )}
          <button className="principal">{existe ? 'Salvar' : 'Adicionar'}</button>
        </footer>
      </form>
    </Janela>
  )
}

const COLUNAS = [
  ['nome', 'obrigatória', 'Ana Souza'],
  ['funcao', 'obrigatória. Mais de uma: separe com |', 'Atendimento | Caixa'],
  ['carga_horaria_semanal', 'horas do contrato. Vazio vale 42', '40'],
  ['turnos', 'nomes dos turnos do plano. Vazio vale todos', 'Manhã | Tarde'],
  ['dias_indisponiveis', 'seg, ter, qua, qui, sex, sab, dom', 'dom'],
  ['ausencias', 'dia ou período', '10/02/2027 a 20/02/2027'],
  ['validade_documento', 'CNH, certificado', '15/09/2027'],
]

function Importar({ plano, importar, fechar }: { plano: Plano; importar: (p: Pessoa[], trocar: boolean) => void; fechar: () => void }) {
  const [lido, setLido] = useState<Importacao | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [nome, setNome] = useState('')
  const [trocar, setTrocar] = useState(doExemploAinda([plano]))
  const [sobre, setSobre] = useState(false)
  const entrada = useRef<HTMLInputElement>(null)

  async function abrir(f: File | undefined) {
    if (!f) return
    setErro(null)
    setLido(null)
    setNome(f.name)
    try {
      setLido(await api.importar(f, Object.fromEntries(plano.turnos.map((t) => [t.nome, t.id]))))
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }
  }

  const n = lido?.pessoas.length ?? 0
  return (
    <Janela titulo="Importar equipe de um CSV" fechar={fechar}>
      <div className="formulario">
        <button
          type="button"
          className={sobre ? 'soltar sobre' : 'soltar'}
          onClick={() => entrada.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setSobre(true)
          }}
          onDragLeave={() => setSobre(false)}
          onDrop={(e) => {
            e.preventDefault()
            setSobre(false)
            abrir(e.dataTransfer.files[0])
          }}
        >
          <b>{nome || 'Escolha o arquivo ou solte aqui'}</b>
          <span>{nome ? 'Clique para trocar o arquivo' : 'CSV do Excel, do Google Planilhas ou do LibreOffice'}</span>
        </button>
        <input
          ref={entrada}
          type="file"
          accept=".csv,text/csv,.txt"
          hidden
          onChange={(e) => {
            abrir(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {erro && (
          <div className="faixa critica" role="alert">
            <Icone nome="alerta" /> <span>{erro}</span>
          </div>
        )}
        {!lido && (
          <>
            <p>
              Uma pessoa por linha, com estas colunas. <a href={modeloCsv(plano)} download>Baixe o modelo</a> e cole seus dados nele.
            </p>
            <div className="rolagem">
              <table className="lista estatica pilha">
                <thead>
                  <tr>
                    <th>Coluna</th>
                    <th>O que vai nela</th>
                    <th>Exemplo</th>
                  </tr>
                </thead>
                <tbody>
                  {COLUNAS.map(([c, o, e]) => (
                    <tr key={c}>
                      <td>
                        <code>{c}</code>
                      </td>
                      <td>{o}</td>
                      <td>{e}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {lido && (
          <div role="status">
            <p>
              <b>
                {n} {n === 1 ? 'pessoa pronta' : 'pessoas prontas'} para entrar
              </b>
              {n > 0 && <>: {lido.pessoas.slice(0, 4).map((p) => p.nome).join(', ')}{n > 4 && ` e mais ${n - 4}`}.</>}
            </p>
            {lido.erros.length > 0 && (
              <>
                <p>Estas linhas ficam de fora. Corrija no arquivo e escolha de novo, ou importe só as outras.</p>
                <ul className="avisos">
                  {lido.erros.slice(0, 50).map((e, i) => (
                    <li className="critica" key={i}>
                      <Icone nome="alerta" />
                      <span>
                        <b>Linha {e.linha}</b>, {e.coluna}: {e.mensagem}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {lido.colunas_ignoradas.length > 0 && <p className="ajuda">Colunas que o programa não usa: {lido.colunas_ignoradas.join(', ')}.</p>}
            {plano.pessoas.length > 0 && (
              <fieldset className="escolhas">
                <legend>Quem já está na equipe ({plano.pessoas.length})</legend>
                <label>
                  <input type="radio" name="modo" checked={!trocar} onChange={() => setTrocar(false)} />
                  <span>
                    Ficam<small>Quem tem o mesmo nome é atualizado</small>
                  </span>
                </label>
                <label>
                  <input type="radio" name="modo" checked={trocar} onChange={() => setTrocar(true)} />
                  <span>
                    Saem<small>A equipe passa a ser só a do arquivo</small>
                  </span>
                </label>
              </fieldset>
            )}
          </div>
        )}
        <footer>
          <button
            className="principal"
            disabled={!n}
            onClick={() => {
              importar(lido!.pessoas, trocar)
              fechar()
            }}
          >
            {n ? `Importar ${n}` : 'Importar'}
          </button>
        </footer>
      </div>
    </Janela>
  )
}
