"""Relatório HTML e CSV da escala."""

from __future__ import annotations

import csv
from html import escape
from pathlib import Path

from .auditoria import Resumo, Violacao
from .modelos import DIAS_DA_SEMANA, Problema, duracao, para_hora
from .pagina import Html, barras, kpis, legenda, pagina, secao, selo, tabela
from .solver import Escala

CSS_ESCALA = """<style>
.escala td,.escala th{padding:4px;border-bottom:1px solid var(--fio);min-width:64px;font-size:12px}
.escala td:first-child,.escala th:first-child{position:sticky;left:0;background:var(--folha);min-width:132px;font-size:14px}
.escala .fds{background:var(--fundo)}
.j{display:block;background:var(--s1-claro);border-radius:5px;padding:4px 6px;line-height:1.35}
.j.extra{box-shadow:inset 0 -3px 0 var(--s2)}
.aus{color:var(--tinta2)}
</style>"""


def _grade(problema: Problema, escala: Escala) -> Html:
    dias = problema.calendario
    topo = "".join(
        f'<th class="{"fds" if d.weekday() > 4 else ""}">{DIAS_DA_SEMANA[d.weekday()]}<br>{d:%d/%m}</th>' for d in dias
    )
    linhas = []
    for m in problema.motoristas:
        celulas = []
        for d in dias:
            classe = "fds" if d.weekday() > 4 else ""
            j = escala.atribuicoes.get((m.id, d))
            motivo = m.impedimento(d)
            if j:
                dica = "\n".join([f"{m.nome}, {d:%d/%m}"] + [f"{v.horario}  {v.linha}" for v in j.viagens])
                dica += f"\nTrabalho {duracao(j.trabalho)}" + (f", extra {duracao(j.extra)}" if j.extra else "")
                conteudo = (
                    f'<span class="j{" extra" if j.extra else ""}" data-dica="{escape(dica)}">'
                    f"{para_hora(j.inicio)}<br>{para_hora(j.fim)}</span>"
                )
            elif motivo:
                conteudo = f'<span class="aus" data-dica="{escape(motivo)}">indisp.</span>'
            else:
                conteudo = '<span class="aus">folga</span>'
            celulas.append(f'<td class="{classe}">{conteudo}</td>')
        linhas.append(f"<tr><td>{escape(m.nome)}</td>{''.join(celulas)}</tr>")
    return Html(
        f'{CSS_ESCALA}<div class="rolagem"><table class="escala"><thead><tr><th>Motorista</th>{topo}</tr></thead>'
        f"<tbody>{''.join(linhas)}</tbody></table></div>"
    )


def gerar_html(
    problema: Problema, escala: Escala, resumo: Resumo, violacoes: list[Violacao], manual: Resumo | None
) -> str:
    cobertas = resumo.viagens - resumo.descobertas
    blocos = [
        kpis(
            [
                ("Viagens cobertas", f"{cobertas} de {resumo.viagens}", "no período inteiro"),
                ("Hora extra", duracao(resumo.extra_min), "somando toda a equipe"),
                ("Motoristas escalados", resumo.motoristas_usados, f"de {len(problema.motoristas)} cadastrados"),
                (
                    "Conferência das regras",
                    selo("critico", f"{len(violacoes)} violações") if violacoes else selo("bom", "Nenhuma violação"),
                    "auditoria separada do solver",
                ),
            ]
        )
    ]
    if manual:
        blocos.append(
            secao(
                "Comparação com a escala feita em ordem",
                tabela(
                    ["", "Em ordem, como na planilha", "Otimizada"],
                    [
                        ["Viagens sem motorista", manual.descobertas, resumo.descobertas],
                        ["Hora extra", duracao(manual.extra_min), duracao(resumo.extra_min)],
                        ["Jornadas abertas", manual.jornadas, resumo.jornadas],
                        ["Motoristas usados", manual.motoristas_usados, resumo.motoristas_usados],
                    ],
                    numericas=(1, 2),
                ),
                "A primeira coluna entrega cada viagem à primeira pessoa disponível, com as mesmas regras.",
            )
        )
    if escala.descobertas:
        blocos.append(
            secao(
                "Viagens sem motorista",
                tabela(
                    ["Data", "Linha", "Horário"], [[f"{v.dia:%d/%m}", v.linha, v.horario] for v in escala.descobertas]
                ),
                "Ninguém da equipe pode fazer estas viagens sem quebrar uma regra. É aqui que falta gente.",
            )
        )
    if violacoes:
        blocos.append(
            secao("Violações", tabela(["Regra", "Quem", "Detalhe"], [[v.regra, v.quem, v.detalhe] for v in violacoes]))
        )
    blocos.append(
        secao(
            "Escala",
            (legenda([("Jornada", "var(--s1-claro)"), ("Com hora extra", "var(--s2)")]) if resumo.extra_min else "")
            + _grade(problema, escala),
            "Cada bloco mostra início e fim da jornada. Passe o cursor para ver as viagens.",
        )
    )
    nomes = {m.id: m.nome for m in problema.motoristas}
    horas = sorted(resumo.horas_por_motorista.items(), key=lambda i: -i[1])
    blocos.append(
        secao(
            "Horas por motorista",
            barras([(nomes[i], h, duracao(h), f"{nomes[i]}: {duracao(h)} no período") for i, h in horas]),
            "Quem teve ausência ou documento vencido fica fora do equilíbrio de horas.",
        )
    )
    fim = problema.calendario[-1]
    return pagina("Escala de motoristas", f"{problema.inicio:%d/%m/%Y} a {fim:%d/%m/%Y}", "".join(blocos))


def gravar_csv(problema: Problema, escala: Escala, caminho: Path) -> None:
    with caminho.open("w", newline="", encoding="utf-8-sig") as arquivo:
        saida = csv.writer(arquivo, delimiter=";")
        saida.writerow(["data", "motorista", "linha", "saida", "chegada", "viagem"])
        nomes = {m.id: m.nome for m in problema.motoristas}
        for (mid, dia), jornada in sorted(escala.atribuicoes.items(), key=lambda i: (i[0][1], i[0][0])):
            for v in jornada.viagens:
                saida.writerow([dia.isoformat(), nomes[mid], v.linha, para_hora(v.inicio), para_hora(v.fim), v.id])
        for v in escala.descobertas:
            saida.writerow([v.dia.isoformat(), "SEM MOTORISTA", v.linha, para_hora(v.inicio), para_hora(v.fim), v.id])
