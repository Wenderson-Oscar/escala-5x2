import type { Lei } from '../App'
import { Divisao } from '../pecas'
import { Regras, RegrasDaEquipe, folgada, mudouAlguma } from './Regras'
import { DiasFechados, type Props, Turnos, Vagas, vagasDe } from './Turnos'

const codigo = (grupo: string) => grupo.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()

/** Turnos, vagas e regras num pop-up só. Cada parte tem o seu endereço: #/turnos, #/vagas, #/fechados e #/regras/... */
export function Ajustes({ lei, onde, ...dados }: Props & { lei: Lei | null; onde: string }) {
  const { plano, diagnostico, mudarComVolta } = dados
  const grupos = [...new Set(lei?.campos.map((c) => c.grupo))].map((g) => ({ id: `regras/${codigo(g)}`, nome: g }))
  const itens = [
    { id: 'turnos', nome: 'Turnos', grupo: 'Turnos e vagas', conta: plano.turnos.length },
    {
      id: 'vagas',
      nome: 'Vagas por semana',
      grupo: 'Turnos e vagas',
      conta: plano.funcoes.reduce((n, f) => n + vagasDe(plano, f), 0),
      alerta: Object.values(diagnostico?.capacidade ?? {}).some((c) => c.minimo > c.tem) ? 'Falta gente para uma função' : undefined,
    },
    { id: 'fechados', nome: 'Dias fechados', grupo: 'Turnos e vagas', conta: plano.dias_fechados.length },
    ...grupos.map((g) => ({ ...g, grupo: 'Regras', alerta: lei && folgada(plano, lei, g.nome) ? 'Abaixo da proteção da lei' : undefined })),
    { id: 'regras/equipe', nome: 'Só da sua equipe', grupo: 'Regras', conta: plano.regras_da_equipe.length },
  ]
  const atual = itens.find((i) => i.id === onde)?.id ?? grupos[0]?.id ?? 'turnos'
  const grupo = grupos.find((g) => g.id === atual)?.nome

  return (
    <Divisao
      rotulo="Partes"
      itens={itens}
      atual={atual}
      escolher={(id) => (location.hash = `/${id}`)}
      pe={
        lei &&
        atual.startsWith('regras/') &&
        mudouAlguma(plano, lei) && (
          <button className="discreto" onClick={() => mudarComVolta('Regras de volta ao padrão', (p) => ({ ...p, regras: {} }))}>
            Voltar ao padrão da lei
          </button>
        )
      }
    >
      {atual === 'turnos' && <Turnos {...dados} />}
      {atual === 'vagas' && <Vagas {...dados} />}
      {atual === 'fechados' && <DiasFechados {...dados} />}
      {atual === 'regras/equipe' && <RegrasDaEquipe {...dados} />}
      {lei && grupo && <Regras plano={plano} lei={lei} grupo={grupo} mudar={dados.mudar} />}
    </Divisao>
  )
}
