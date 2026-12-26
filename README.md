# Escala 5x2

Monta a escala de trabalho de qualquer equipe no regime 5x2: loja, transporte, aeroporto, portaria, clínica. Você diz quem são as pessoas, quais são os turnos e quantas pessoas cada um pede. O programa cobre as vagas, respeita as regras e confere o resultado.

*Staff scheduling for Brazil's 5x2 work week. FastAPI, Google OR-Tools and React. Runs locally or in one container.*

![O programa em 50 segundos: importar a equipe, dizer turnos e regras, gerar o mês e o ano, trocar, ver de cinco jeitos, filtrar e baixar](docs/tour.gif)

## Como abrir

Baixe o projeto:

```bash
git clone https://github.com/Wenderson-Oscar/escala-5x2.git
cd escala-5x2
```

Com [Docker](https://www.docker.com/):

```bash
docker compose up --build
```

Ou sem Docker, com [Node](https://nodejs.org/) 22 ou mais novo e [uv](https://docs.astral.sh/uv/):

```bash
npm start
```

Nos dois casos, abra <http://localhost:5252>. Sem conta, ele abre com um exemplo de dados fictícios para você experimentar, e há mais dois: uma empresa de transporte e a equipe de solo de um aeroporto. Com conta, começa vazio.

## Fazer a sua escala

1. No menu do plano, no topo, escolha **Criar plano** e diga se a escala é mensal, quinzenal ou semanal.
2. Em **Pessoas**, adicione uma por vez ou importe um CSV.
3. Em **Turnos e regras**, diga os horários dos turnos e, em **Vagas por semana**, quantas pessoas cada um pede em cada dia.
4. No mesmo pop-up, confira as regras. Elas já vêm com o padrão da lei.
5. Clique em **Gerar escala**.

Turnos, vagas, dias fechados e regras ficam num pop-up só, por cima da escala, e cada mudança é salva na hora.

![Turnos e regras num pop-up só](docs/regras.png)

A aba **Como usar**, dentro do programa, mostra cada passo com um texto curto e um GIF.

Depois dá para trocar qualquer turno com um clique. Antes de aceitar, o programa mostra qual regra a troca quebraria. O que foi mudado à mão ganha um cadeado, e o próximo cálculo tenta manter. As setas **Desfazer** e **Refazer**, ou Ctrl+Z, voltam qualquer mudança do plano.

## Por mês, quinzena ou semana

O botão do período, no começo da barra da escala, abre os três modos:

| Modo | O que gera |
|---|---|
| **Mensal** | do dia 1 ao último dia do mês |
| **Quinzenal** | 2 semanas, de segunda a domingo |
| **Semanal** | 1 semana, de segunda a domingo |

Cada período gerado fica guardado, e o seguinte já começa sabendo quem trabalhou nos últimos 14 dias. Se uma troca no anterior quebrar o descanso na virada, a regra quebrada aparece no seguinte. Folgas e horas se contam por semana, e o mês corta semanas no meio. Por isso o cálculo planeja as semanas das pontas inteiras e mostra só os dias do mês: ninguém chega ao dia 1 com a semana já estourada.

## O ano inteiro

A visão **Ano** mostra os doze meses, e **Gerar 12 meses** calcula um depois do outro. Com uma equipe de 20 pessoas, leva uns dois minutos.

- **Divide por igual ao longo do ano.** Cada mês olha os doze anteriores: quem trabalhou mais domingos, noites ou feriados do que o grupo recebe menos no mês seguinte. A conta é pelos dias em que a pessoa podia trabalhar, então quem tirou férias ou entrou em março não fica devendo.
- **O que passou fica travado.** Um mês que terminou só muda se você destravar, para corrigir um dia. No mês em andamento, os dias até hoje ficam como estão.
- **Uma mudança só refaz o que precisa.** Marcou férias em julho? Só julho fica como **mudou**, e gerar de novo não mexe no resto do ano, fora os primeiros dias de agosto se a virada pedir.
- **Uma equipe só.** Quem entra, sai ou muda de horário muda em todos os meses abertos. Os travados guardam a equipe da época.

Os feriados nacionais e a Sexta-feira Santa já vêm marcados. Os da cidade e do estado você soma em **Turnos e regras → Dias fechados**.

![O ano: um mês por coluna, com os domingos de cada pessoa e a diferença para a média](docs/ano.png)

## Filtrar

A faixa acima da escala mostra só o que interessa, sem mudar a escala:

- **Semana:** um clique em 1ª, 2ª, 3ª semana, ou as setas para andar de uma em uma. Na ponta do mês, a seta abre o mês ao lado.
- **Pessoas:** uma, algumas ou um grupo inteiro.
- **Dias:** qualquer dia da semana, com atalhos para segunda a sexta e fim de semana.
- **Função:** só quem faz aquela função.

O filtro vale em todas as visões e na impressão. No **Ano**, só o de pessoas e o de função. O CSV sai sempre com a escala inteira.

## Cinco jeitos de ver

| Visão | Responde |
|---|---|
| **Calendário** | Quem trabalha em cada dia, com horas, folgas e domingos de cada um |
| **Por turno** | Quem está em cada turno, e onde falta gente |
| **Linha do dia** | Quantas pessoas estão presentes a cada hora |
| **Por pessoa** | A escala de uma pessoa, semana por semana, com horas, folgas, domingos, feriados e noites |
| **Ano** | O que já foi gerado, e quantos domingos, noites e feriados cada um fez |

No calendário do mês, a cor é o turno, o número é a hora de entrada e **F** é folga. Um canto colorido marca quem está em outra função. A última linha conta as vagas cobertas de cada dia.

![Calendário da equipe, uma linha por pessoa](docs/calendario.png)
![Por turno](docs/turnos.png)
![Linha do dia](docs/dia.png)
![Por pessoa](docs/pessoa.png)

## O CSV da equipe

Baixe o modelo em **Pessoas → Importar CSV**. Uma pessoa por linha:

| Coluna | O que vai nela | Exemplo |
|---|---|---|
| `nome` | obrigatória | `Ana Souza` |
| `funcao` | obrigatória. Mais de uma: separe com `\|` | `Atendimento \| Caixa` |
| `carga_horaria_semanal` | horas do contrato. Vazio vale 42 | `40` |
| `turnos` | nomes dos turnos do plano. Vazio vale todos | `Manhã \| Tarde` |
| `dias_indisponiveis` | `seg`, `ter`, `qua`, `qui`, `sex`, `sab`, `dom` | `dom` |
| `ausencias` | dia ou período | `10/02/2027 a 20/02/2027` |
| `validade_documento` | CNH, certificado | `15/09/2027` |

Aceita ponto e vírgula ou vírgula, e arquivos do Excel, do Google Planilhas e do LibreOffice. Se uma linha tiver erro, a tela diz qual é e o que corrigir, e as outras entram.

## As regras

Os campos são fixos e os valores são seus. Se um valor proteger menos que a lei, a tela avisa. Conferido em 25/12/2026:

| Regra | Padrão | De onde vem |
|---|---|---|
| Jornada por semana | 42 h; 40 h a partir de 16/12/2027 | [EC 141/2026](https://www2.camara.leg.br/legin/fed/emecon/2026/emendaconstitucional-141-16-outubro-2026-800062-publicacaooriginal-181622-pl.html) |
| Jornada por dia | 8h24; 8 h a partir de 16/12/2027 | Constituição, art. 7º, e STF, ADI 8041 |
| Hora extra | até 2 h por dia e 4 h por semana | CLT, art. 59. O limite semanal é mais rígido que a lei |
| Hora noturna reduzida | das 22h às 5h, e depois das 5h num turno da noite, 52min30s contam como 1 h | CLT, art. 73, §§ 1º e 5º |
| Folgas | 2 por semana, de 24 h cada, somadas ao descanso entre jornadas | EC 141/2026 e Portaria MTE 2.041/2026 |
| Descanso entre jornadas | 11 h | CLT, art. 66 |
| Dias seguidos de trabalho | no máximo 6 | Portaria MTE 2.041/2026 |
| Domingos seguidos de trabalho | no máximo 2 | Lei 10.101/2000, para o comércio |

Também dá para somar regras da equipe: duas pessoas que não ficam no mesmo turno, limite de vezes num turno e folga depois de um turno.

**Isto não é parecer jurídico.** A convenção coletiva pode mudar qualquer valor. Pilotos e comissários (Lei 13.475/2017) e motoristas profissionais (Lei 13.103/2015) têm limites próprios, como horas de voo e tempo ao volante, que o programa não calcula.

## Contas

Sem conta, o programa abre direto e os planos ficam só no navegador de quem usa. Serve para testar e para quem faz a escala sozinho.

Para guardar no servidor e mostrar a escala à equipe, clique em **Criar conta**, no topo:

1. A primeira conta é a do **gestor**, que vê e muda tudo. Os planos que você fez no navegador vão junto, e você escolhe quais; os exemplos ficam de fora. Se não houver nenhum, a conta começa vazia. Dali em diante, só entra quem tem conta.
2. Em **Contas**, crie um link para cada pessoa e mande a ela. O link vale 7 dias e uma vez só; com ele, a pessoa escolhe usuário e senha.
3. **Publique** o mês. O **colaborador** vê só a própria escala, no celular ou no computador, e só os meses publicados.

Esqueceu a senha? O gestor cria um link de **Senha nova**. Se quem esqueceu foi o único gestor, no servidor:

```bash
uv run escala-senha usuario                     # ou, com Docker:
docker compose exec escala escala-senha usuario
```

Tudo o que se cria também se muda e se apaga:

| O quê | Onde apagar |
|---|---|
| Plano, com a equipe e todas as escalas | menu do plano → **Apagar este plano** |
| Só a escala de um período | menu do plano → **Apagar só a escala**, ou clique no mês na visão **Ano** |
| Pessoas | lixeira na linha, ou marque várias e **Apagar** |
| Turnos, funções, vagas, feriados e regras da equipe | lixeira ao lado, em **Turnos e regras** |
| Acesso de alguém ou um link já enviado | **Contas** |
| A conta e todos os dados do servidor | **Contas → Minha conta → Apagar tudo**, com a senha |

Dois gestores podem trabalhar ao mesmo tempo. Se os dois mudarem a mesma coisa, o segundo é avisado de que a última mudança dele não foi salva e vê como ficou, em vez de apagar a do outro sem saber.

## Onde ficam os dados

| | Onde | Cópia |
|---|---|---|
| **Sem conta** | no navegador de quem usa. Limpar os dados do navegador apaga os planos | menu do plano → **Salvar uma cópia em arquivo** |
| **Com conta** | num arquivo SQLite no servidor: `dados/escala.db`, ou o volume `dados` do Docker | **Contas → Minha conta → Baixar tudo num arquivo** |

Para voltar uma cópia do banco, pare o programa e ponha o arquivo no lugar de `escala.db`. Ela tem nomes, férias e contas da equipe: guarde como guardaria a folha de pagamento. As senhas e os links são guardados só como resumo, que não dá para ler de volta.

`docker compose down` mantém os dados; `docker compose down -v` apaga.

## Hospedar

O `Dockerfile` serve para qualquer lugar que rode um contêiner com um disco que não se apaga.

1. Monte um volume em `/dados`. O programa roda com o usuário `escala`, que precisa poder gravar ali.
2. Ponha HTTPS na frente. O proxy precisa mandar `X-Forwarded-Proto`, como a maioria já faz.
3. **Crie a conta do gestor assim que estiver no ar.** Até lá, quem tiver o endereço pode criar.
4. Rode uma cópia só do contêiner: o SQLite é de um servidor por vez.

Para uma demonstração aberta, sem contas e com os planos no navegador de cada visitante, use `ESCALA_DEMONSTRACAO=1`.

| Variável | Padrão | Para quê |
|---|---|---|
| `PORT` | `5252` | porta |
| `HOST` | `127.0.0.1`; `0.0.0.0` no contêiner | endereço em que o servidor escuta |
| `ESCALA_BANCO` | `dados/escala.db`; `/dados/escala.db` no contêiner | arquivo do banco |
| `ESCALA_DEMONSTRACAO` | desligado | `1` tira as contas e o banco |
| `ESCALA_CALCULOS` | `2` | cálculos ao mesmo tempo; os outros esperam na fila |
| `ESCALA_SEGUNDOS_MAX` | `180` | tempo máximo de um cálculo. Abaixo dele, o tempo segue o tamanho da equipe: num mês, 20 s até umas 60 pessoas, cerca de 1 min com 200 e 3 min com 500. Ao gerar vários meses, cada um leva a metade |

## Como funciona

- **O cálculo** (`solver.py`) usa o CP-SAT, do OR-Tools. Parte de uma escala montada em menos de um segundo, que distribui o trabalho por igual (`melhor_partida`, em `em_ordem.py`). Depois cobre as vagas que faltam, evita hora extra e por fim equilibra folgas e horas. Se faltar gente, a vaga aparece vazia, em vez de "impossível".
- **A conferência** (`auditoria.py`) refaz as contas sem usar nada do cálculo, a cada mudança.
- **A comparação** (`em_ordem.py`) preenche as vagas uma a uma, como numa planilha. O número de vagas que ficariam vazias assim aparece no aviso ao fim de cada cálculo.

- **O histórico** (`historico.ts`) soma o que cada pessoa fez nos doze meses anteriores e manda junto com o pedido. O cálculo usa a diferença para a média do grupo como desempate, abaixo das vagas e das regras.
- **O banco** (`banco.py` e `contas.py`) é SQLite, sem outro serviço para instalar. Cada equipe e cada período têm um número de versão, para uma gravação atrasada não apagar a de outra pessoa.

Limites: até 500 pessoas e 12 turnos por plano, um turno por pessoa por dia, e uma empresa por instalação: todo gestor vê todas as equipes.

## Desenvolver

```bash
uv run escala        # a API, na porta 5252
npm run dev          # a página, na porta 5253, recarrega sozinha
uv run pytest        # cada regra tem um caso que a quebra
```

Os exemplos vêm com a escala calculada. Depois de mudar `exemplos.py`, rode `uv run python scripts/calcular_exemplos.py`.

Os GIFs da aba Como usar e as imagens deste arquivo são gravados no programa de verdade. Depois de mudar uma tela, rode `npm run montar` e grave de novo, com o Chrome instalado. A gravação usa um servidor e um banco só dela. Sem nome de passo, grava tudo; `tour` é o GIF do começo deste arquivo e `telas` são as imagens:

```bash
uv run --no-project --with playwright --with pillow python scripts/gravar_ajuda.py tour telas
```
