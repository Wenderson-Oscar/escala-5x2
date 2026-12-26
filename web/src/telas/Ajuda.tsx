import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { Sessao } from '../tipos'

interface Passo {
  id: string
  titulo: string
  curto: string
  texto: ReactNode
  cena: string
  ir: [string, string]
}

const PASSOS: Passo[] = [
  {
    id: 'plano',
    curto: 'Crie o plano',
    titulo: 'Crie o seu plano',
    texto: (
      <>
        <p>
          Clique no <b>nome do plano</b>, no topo, e em <b>Criar plano</b>. Numa conta nova ainda não há plano nenhum, e o botão já está no meio da tela.
        </p>
        <p>
          Dê um nome e escolha se a escala é <b>mensal</b>, <b>quinzenal</b> ou <b>semanal</b>.
        </p>
      </>
    ),
    cena: 'O menu do plano é aberto, Criar plano é clicado e o nome Café da Praça é digitado.',
    ir: ['#/escala', 'Ir para a escala'],
  },
  {
    id: 'pessoas',
    curto: 'Coloque a equipe',
    titulo: 'Coloque a equipe, uma pessoa por vez',
    texto: (
      <>
        <p>
          Em <b>Pessoas</b>, clique em <b>Adicionar pessoa</b>. Só o nome e a função são obrigatórios.
        </p>
        <p>Se alguém tem férias, não trabalha num dia da semana ou só faz um turno, marque ali mesmo.</p>
        <p>
          Para tirar alguém, clique na <b>lixeira</b> da linha. Para tirar várias pessoas de uma vez, marque os quadrados e clique em <b>Apagar</b>.
        </p>
      </>
    ),
    cena: 'Uma pessoa chamada Ana Souza é adicionada com a função Atendimento.',
    ir: ['#/pessoas', 'Ir para Pessoas'],
  },
  {
    id: 'csv',
    curto: 'Ou importe a lista',
    titulo: 'Ou traga a lista pronta de uma planilha',
    texto: (
      <>
        <p>
          Clique em <b>Importar CSV</b> e baixe o modelo. Preencha uma pessoa por linha, salve como CSV e escolha o arquivo.
        </p>
        <p>Antes de importar, você vê quantas pessoas vão entrar. Se uma linha tiver erro, a tela diz qual é e o que corrigir.</p>
      </>
    ),
    cena: 'Um arquivo CSV é escolhido, a tela mostra oito pessoas prontas e elas entram na equipe.',
    ir: ['#/pessoas', 'Ir para Pessoas'],
  },
  {
    id: 'turnos',
    curto: 'Diga os turnos',
    titulo: 'Diga os turnos e quantas pessoas cada um pede',
    texto: (
      <>
        <p>
          Clique em <b>Turnos e regras</b>. Em <b>Turnos</b>, crie os horários de trabalho. Em <b>Vagas por semana</b>, diga quantas pessoas cada turno pede em cada dia.
        </p>
        <p>
          Preencha a segunda e clique em <b>Repetir a segunda</b> para copiar para a semana toda. Zero quer dizer que ninguém trabalha.
        </p>
      </>
    ),
    cena: 'O pop-up Turnos e regras é aberto em Vagas por semana. O número 2 é escrito na segunda-feira de cada turno e repetido para os outros dias.',
    ir: ['#/vagas', 'Abrir as vagas'],
  },
  {
    id: 'regras',
    curto: 'Confira as regras',
    titulo: 'Confira as regras',
    texto: (
      <>
        <p>
          As regras ficam no mesmo pop-up, <b>Turnos e regras</b>. Elas já vêm com o padrão da lei, então dá para seguir sem mexer. Se um valor proteger menos que a lei, aparece um <b>aviso</b>.
        </p>
        <p>
          Em <b>Só da sua equipe</b>, some as suas, como duas pessoas que não podem ficar no mesmo turno.
        </p>
      </>
    ),
    cena: 'As folgas por semana mudam para 1, aparece um aviso, e o valor volta para 2. Depois entra uma regra da equipe.',
    ir: ['#/regras', 'Abrir as regras'],
  },
  {
    id: 'gerar',
    curto: 'Gere a escala',
    titulo: 'Gere a escala',
    texto: (
      <>
        <p>
          Clique em <b>Gerar escala</b>, no topo. Equipes pequenas ficam prontas em segundos; um mês de uma equipe grande pode levar de um a três minutos.
        </p>
        <p>
          A linha de baixo diz se todas as vagas foram cobertas e se alguma regra foi quebrada. Quando a equipe, os turnos ou as regras mudam, o botão acende: gere de novo.
        </p>
      </>
    ),
    cena: 'Gerar escala é clicado e o calendário aparece com todas as vagas cobertas.',
    ir: ['#/escala', 'Ir para a escala'],
  },
  {
    id: 'periodo',
    curto: 'Mês, quinzena ou semana',
    titulo: 'Gere por mês, quinzena ou semana',
    texto: (
      <>
        <p>
          Clique em <b>Mensal</b>, na barra da escala, e escolha o tamanho e a data. A equipe, os turnos e as regras são os mesmos.
        </p>
        <p>
          A escala anterior continua guardada, e o descanso vale na virada: quem trabalhou no fim do mês folga no começo do outro. Para voltar a um mês já gerado, clique nele.
        </p>
      </>
    ),
    cena: 'O pop-up do período é aberto, os modos quinzenal e mensal são mostrados e a escala do mês seguinte é gerada.',
    ir: ['#/periodo', 'Escolher o período'],
  },
  {
    id: 'ano',
    curto: 'Ou o ano inteiro',
    titulo: 'Gere o ano inteiro',
    texto: (
      <>
        <p>
          Abra a visão <b>Ano</b> e clique em <b>Gerar</b>. Os meses saem um depois do outro, e cada um olha os anteriores para dividir <b>domingos, noites e feriados</b> por igual. A coluna Diferença mostra quem fez mais ou menos do que a média.
        </p>
        <p>
          O mês que passou fica <b>travado</b>. Se algo mudar depois, como férias, o mês atingido fica marcado como <b>mudou</b>: gere de novo, e os outros continuam como estão.
        </p>
      </>
    ),
    cena: 'A visão Ano é aberta, Gerar é clicado e os doze meses ficam prontos. A tabela mostra quantos domingos e feriados cada pessoa faz.',
    ir: ['#/escala/ano', 'Ir para o ano'],
  },
  {
    id: 'trocar',
    curto: 'Troque à mão',
    titulo: 'Troque um turno à mão',
    texto: (
      <>
        <p>
          Clique em qualquer dia de uma pessoa e escolha outro turno ou folga. O que quebraria uma regra aparece em <b>vermelho</b>.
        </p>
        <p>
          A troca ganha um <b>cadeado</b>, e o próximo cálculo tenta manter. Errou? Use a seta de <b>desfazer</b>. Onde falta gente, clique em <b>Falta 1</b>, na visão Por turno, para ver quem pode cobrir.
        </p>
      </>
    ),
    cena: 'Um dia de Alice é clicado, o turno muda de Fechamento para Intermediário e ganha um cadeado.',
    ir: ['#/escala/calendario', 'Ir para o calendário'],
  },
  {
    id: 'filtrar',
    curto: 'Veja só o que interessa',
    titulo: 'Veja só o que interessa',
    texto: (
      <>
        <p>
          Clique na <b>semana</b> que quer ver, ou use as setas para andar de uma em uma. <b>Mês todo</b> volta ao mês inteiro.
        </p>
        <p>
          Em <b>Pessoas</b>, marque uma, algumas ou um grupo. Em <b>Dias</b>, escolha os dias da semana. O filtro vale também na impressão, e não muda a escala. <b>Limpar</b> mostra tudo de novo.
        </p>
      </>
    ),
    cena: 'A terceira semana é escolhida, a seta passa para a quarta, duas pessoas são marcadas e a escala delas aparece na visão Por pessoa, de uma semana para a outra.',
    ir: ['#/escala/calendario', 'Ir para o calendário'],
  },
  {
    id: 'visoes',
    curto: 'Veja e entregue',
    titulo: 'Veja de quatro jeitos e entregue',
    texto: (
      <>
        <ul>
          <li>
            <b>Calendário:</b> quem trabalha em cada dia. No mês, a cor é o turno, o número é a hora de entrada e F é folga
          </li>
          <li>
            <b>Por turno:</b> quem está em cada turno e onde falta gente
          </li>
          <li>
            <b>Linha do dia:</b> quantas pessoas há a cada hora
          </li>
          <li>
            <b>Por pessoa:</b> a escala de cada um, semana por semana
          </li>
        </ul>
        <p>
          <b>Imprimir</b> sai com a visão que está aberta. <b>Baixar CSV</b> abre no Excel.
        </p>
      </>
    ),
    cena: 'As quatro visões da mesma escala são abertas, uma depois da outra.',
    ir: ['#/escala/turnos', 'Ir para Por turno'],
  },
]

const CONTAS: Passo = {
  id: 'contas',
  curto: 'Mostre à equipe',
  titulo: 'Dê a cada pessoa a própria escala',
  texto: (
    <>
      <p>
        Clique em <b>Criar conta</b>, no topo. A sua conta é a do gestor, e os planos que você fez passam a ficar guardados no servidor. O exemplo não vai junto, a não ser que você marque.
      </p>
      <p>
        Depois, clique no seu nome, no topo, crie um <b>link</b> para cada pessoa e mande a ela. Quando a escala estiver pronta, clique em <b>Publicar</b>: cada um entra e vê só a própria.
      </p>
    </>
  ),
  cena: 'A conta do gestor é criada, a escala é publicada e um link é criado para Alice. No fim aparece a tela que Alice vê, só com a escala dela.',
  ir: ['#/conta', 'Criar conta'],
}

const COPIA = 'Para guardar ou levar a outro computador, abra o menu do plano e escolha Salvar uma cópia em arquivo.'

const DUVIDAS: [string, string][] = [
  [
    'Como apago um plano, uma escala ou uma pessoa?',
    'No menu do plano, no topo, há Apagar só a escala, que deixa a equipe, e Apagar este plano, que tira tudo. Pessoas, turnos, funções, vagas e regras têm uma lixeira ao lado. Se foi sem querer, clique em Desfazer no aviso que aparece embaixo.',
  ],
  ['Por que ficou uma vaga vazia?', 'Porque preencher quebraria uma regra. Some alguém à equipe, peça menos pessoas naquele dia ou cubra à mão, sabendo qual regra quebra.'],
  ['O que é um turno de reforço?', 'É uma pessoa a mais do que o turno pediu, para completar a carga horária dela. Dá para desligar em Turnos e regras, na parte Preferências.'],
  ['E quando o período acabar?', 'Na barra da escala, clique no período e escolha o mês ou a semana seguinte. A equipe continua, e o descanso vale na virada.'],
]

/** Toca só enquanto está na tela, e para quando a pessoa pede. Parado, mostra como termina. */
function Demonstracao({ id, cena }: { id: string; cena: string }) {
  const ref = useRef<HTMLElement>(null)
  const [naTela, setNaTela] = useState(false)
  const [ligado, setLigado] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setNaTela(e!.isIntersecting), { threshold: 0.5 })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  const tipo = naTela && ligado ? 'gif' : 'webp'
  return (
    <figure className="demonstracao" ref={ref}>
      <picture>
        <source media="(max-width: 640px)" srcSet={`/ajuda/${id}-cel.${tipo}`} width={390} height={700} />
        <img src={`/ajuda/${id}-pc.${tipo}`} width={960} height={600} alt={cena} loading="lazy" />
      </picture>
      <button onClick={() => setLigado(!ligado)}>{ligado ? 'Parar' : 'Tocar'}</button>
    </figure>
  )
}

export function Ajuda({ passo, sessao }: { passo: string; sessao: Sessao }) {
  const passos = sessao.contas ? [...PASSOS, sessao.eu ? { ...CONTAS, ir: ['#/contas', 'Abrir as contas'] as Passo['ir'] } : CONTAS] : PASSOS
  const guardados = sessao.eu
    ? 'No servidor, num arquivo só. Clique no seu nome, no topo, e em Minha conta para baixar uma cópia de tudo.'
    : `Só neste navegador. ${COPIA}${sessao.contas ? ' Com uma conta, eles ficam no servidor.' : ''}`
  useEffect(() => {
    if (passo) document.getElementById(`passo-${passo}`)?.scrollIntoView()
    else document.querySelector('main')!.scrollTo(0, 0)
  }, [passo])

  return (
    <div className="ajuda-tela">
      <section>
        <h2>Como usar</h2>
        <p>Do plano em branco à escala pronta. Clique num passo para ir direto a ele.</p>
        <ol className="indice">
          {passos.map((p) => (
            <li key={p.id}>
              <a
                href={`#/ajuda/${p.id}`}
                onClick={() => document.getElementById(`passo-${p.id}`)?.scrollIntoView()}
              >
                {p.curto}
              </a>
            </li>
          ))}
        </ol>
      </section>
      <ol className="guia">
        {passos.map((p) => (
          <li key={p.id}>
            <section id={`passo-${p.id}`}>
              <div className="guia-texto">
                <h2>{p.titulo}</h2>
                {p.texto}
                <a className="botao" href={p.ir[0]}>
                  {p.ir[1]}
                </a>
              </div>
              <Demonstracao id={p.id} cena={p.cena} />
            </section>
          </li>
        ))}
      </ol>
      <section>
        <h2>Dúvidas comuns</h2>
        <dl className="duvidas">
          {[['Onde ficam os meus planos?', guardados] as const, ...DUVIDAS].map(([pergunta, resposta]) => (
            <div key={pergunta}>
              <dt>{pergunta}</dt>
              <dd>{resposta}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
