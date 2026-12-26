import base64
import csv
import io
import json

import pytest
from apoio import TODO_DIA, dia, plano
from fastapi.testclient import TestClient

from escala import planilha
from escala.servidor import app

cliente = TestClient(app)
TURNOS = {"Manhã": "t1", "Noite": "t2"}


def importar(texto: str | bytes, turnos=TURNOS):
    return planilha.importar(texto if isinstance(texto, bytes) else texto.encode(), turnos)


# --- importação ---------------------------------------------------------------


def test_o_modelo_serve_para_plano_sem_turno():
    assert importar(cliente.get("/api/modelo-equipe.csv").content, {})["erros"] == []


def test_o_modelo_que_a_pessoa_baixa_e_importavel():
    baixado = cliente.get("/api/modelo-equipe.csv", params={"turno": list(TURNOS)}).content
    lido = importar(baixado)
    assert lido["erros"] == [] and [p["nome"] for p in lido["pessoas"]] == ["Ana Souza", "Bruno Lima", "Carla Dias"]
    carla = lido["pessoas"][2]
    assert carla["turnos"] == ["t2"] and len(carla["ausencias"]) == 2
    assert lido["pessoas"][1]["funcoes"] == ["Atendimento", "Caixa"]


@pytest.mark.parametrize("separador", [";", ",", "\t"])
@pytest.mark.parametrize("alfabeto", ["utf-8", "utf-8-sig", "cp1252"])
def test_aceita_o_que_o_excel_e_o_google_salvam(separador, alfabeto):
    texto = separador.join(["Nome", "Função", "Carga Horária Semanal"]) + "\r\n" + separador.join(["Zé", "Líder", "40"])
    pessoa = importar(texto.encode(alfabeto))["pessoas"][0]
    assert (pessoa["nome"], pessoa["funcoes"], pessoa["carga_semanal"]) == ("Zé", ["Líder"], 40)


def test_linha_com_erro_diz_onde_e_as_boas_entram():
    lido = importar(
        "nome;funcao;carga_horaria_semanal;turnos;dias_indisponiveis;ausencias\n"
        "Ana;Geral;42;Manhã;dom;\n"
        ";Geral;42;;;\n"
        "Bia;;muitas;Tarde;feriado;32/01/2027\n"
        "ana;Geral;42;;;\n"
    )
    assert [p["nome"] for p in lido["pessoas"]] == ["Ana"]
    assert [(e["linha"], e["coluna"]) for e in lido["erros"]] == [
        (3, "nome"),
        (4, "funcao"),
        (4, "carga_horaria_semanal"),
        (4, "turnos"),
        (4, "dias_indisponiveis"),
        (4, "ausencias"),
        (5, "nome"),
    ]


@pytest.mark.parametrize("ruim", ["", "PK\x03\x04", "pessoa;cargo\nAna;Geral", "nome;funcao\n"])
def test_arquivo_errado_e_explicado(ruim):
    corpo = {"arquivo": base64.b64encode(ruim.encode()).decode(), "turnos": {}}
    resposta = cliente.post("/api/importar", json=corpo)
    assert resposta.status_code == 422 and resposta.json()["erro"]


# --- cálculo, conferência e exportação ----------------------------------------


def calcular(p, **k):
    corpo = {"id": "teste-123", "plano": p.model_dump(mode="json"), "segundos": 4, **k}
    linhas = cliente.post("/api/calcular", json=corpo).text.splitlines()
    return [json.loads(linha) for linha in linhas]


def test_calcula_confere_e_exporta():
    p = plano({"manha": TODO_DIA}, 2)
    p.pessoas[0].nome = "=SOMA(A1)"
    eventos = calcular(p)
    assert eventos[0] == {"tipo": "comeco", "limite": 4}
    assert eventos[1]["tipo"] == "progresso" and eventos[-1]["tipo"] == "resultado"
    corpo = {"plano": p.model_dump(mode="json"), "atribuicoes": eventos[-1]["atribuicoes"]}
    conferida = cliente.post("/api/conferir", json=corpo).json()
    assert conferida["violacoes"] == [] and conferida["resumo"]["vazios"] == 0
    baixada = cliente.post("/api/exportar", json=corpo).content.decode("utf-8-sig")
    linhas = list(csv.DictReader(io.StringIO(baixada), delimiter=";"))
    assert len(linhas) == 14
    assert linhas[0]["pessoa"] == "'=SOMA(A1)"  # não vira fórmula no Excel


def test_opcoes_de_troca_e_de_quem_cobre():
    p = plano({"manha": TODO_DIA, "tarde": TODO_DIA}, 2)
    corpo = {
        "plano": p.model_dump(mode="json"),
        "atribuicoes": {"p0": {dia(0).isoformat(): {"turno": "tarde", "funcao": "Geral"}}},
        "data": dia(1).isoformat(),
    }
    troca = cliente.post("/api/opcoes", json={**corpo, "pessoa": "p0"}).json()
    assert {o["posto"]["turno"]: bool(o["problemas"]) for o in troca} == {"manha": True, "tarde": False}
    cobre = cliente.post("/api/opcoes", json={**corpo, "posto": {"turno": "manha", "funcao": "Geral"}}).json()
    assert [(o["pessoa"], bool(o["problemas"])) for o in cobre] == [("p1", False), ("p0", True)]


def test_erro_de_entrada_chega_em_portugues():
    p = plano({"manha": TODO_DIA}).model_dump(mode="json")
    resposta = cliente.post("/api/diagnostico", json={**p, "inicio": "2027-01-12"})
    assert resposta.status_code == 422 and "segunda-feira" in resposta.json()["erro"]


def test_arquivo_gigante_e_recusado():
    resposta = cliente.post("/api/diagnostico", content=b"x", headers={"content-length": "9999999"})
    assert resposta.status_code == 413
