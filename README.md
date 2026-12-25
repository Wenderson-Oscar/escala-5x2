# Escala de motoristas

Monta a escala de duas semanas de uma empresa de fretamento: quem dirige cada viagem, com jornada, descanso, folgas, férias e documentos respeitados.

*Driver rostering for charter buses with Google OR-Tools: covers every trip, enforces labor rules and audits the result with independent code.*

![Escala de 14 dias com uma linha por motorista](docs/relatorio.png)

## O problema

Na planilha, a escala é feita viagem por viagem. Quando chega o fim da semana, sobra viagem sem motorista, porque as pessoas certas já gastaram as horas em outra linha. Descobrir isso na véspera custa hora extra ou ônibus parado.

## O resultado no exemplo

13 motoristas, 232 viagens, 14 dias. Os dados são fictícios.

| | Em ordem, como na planilha | Otimizada |
|---|---:|---:|
| Viagens sem motorista | 2 | 0 |
| Hora extra | 0h00 | 0h00 |
| Jornadas abertas | 87 | 85 |

A coluna "em ordem" também é um programa: entrega cada viagem à primeira pessoa disponível, com as mesmas regras. O cálculo usou 20 segundos. O número de jornadas varia um pouco com o computador, porque a busca para no tempo combinado.

## Como rodar

Precisa do [uv](https://docs.astral.sh/uv/).

```bash
uv sync
uv run escala-motoristas exemplos/fretamento.json --segundos 20
```

Saem `saida/escala.html`, para ler, e `saida/escala.csv`, para importar em outro sistema.

## Como funciona

- **Modelo de caminho.** O dia de cada pessoa é uma sequência: primeira viagem, ligações e última viagem. A primeira versão listava todas as jornadas possíveis, cerca de 100 mil, e em 60 segundos entregava uma escala pior do que esta em 20.
- **Prioridades em ordem.** Primeiro cobrir as viagens, depois evitar hora extra, depois abrir menos jornadas, não repetir domingo, manter a pessoa na mesma linha e equilibrar as horas.
- **Sempre há resposta.** Se faltar gente, a viagem aparece como descoberta, em vez de "impossível". O cálculo parte da escala em ordem e nunca entrega algo pior do que ela.
- **Auditoria separada.** `auditoria.py` confere a escala pronta sem usar nada do otimizador. Se houver violação, o comando termina com erro.

## As regras

Tudo é parâmetro no JSON, em `regras`. Os valores de partida seguem o que levantei da CLT para motorista de passageiros:

| Regra | Padrão |
|---|---|
| Jornada normal | 8 h por dia e 42 h por semana |
| Hora extra | até 2 h por dia |
| Descanso entre jornadas | 11 h seguidas |
| Folgas | 2 por semana, no máximo 6 dias seguidos de trabalho |
| Espera entre viagens | conta como jornada até 2 h; acima disso é dupla pegada |

**Isto não é parecer jurídico.** A lei muda e cada convenção coletiva tem seus números. Confira com o jurídico da empresa antes de usar.

## Limites

- Não calcula o tempo contínuo ao volante nem o intervalo de refeição.
- Não olha a semana anterior ao período: o descanso na virada precisa ser conferido.
- Considera que toda viagem começa e termina onde a próxima começa. Para o deslocamento vazio, veja o projeto `alocacao-frota`.

## Testes

```bash
uv run pytest
```

Cada regra tem um caso que a quebra, e a auditoria precisa apontá-lo.
