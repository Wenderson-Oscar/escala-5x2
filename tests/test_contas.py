"""Quem entra, o que cada papel alcança e o que o banco guarda."""

import sqlite3

import pytest
from apoio import SEGUNDA, dia, pessoa, plano
from fastapi.testclient import TestClient

from escala import banco, contas
from escala.servidor import app

EQUIPE_ = {"nome": "Loja", "pessoas": [pessoa(0), pessoa(1)], "regras": {}}


@pytest.fixture(autouse=True)
def sem_falhas_antigas():
    contas._falhas.clear()


def navegador() -> TestClient:
    return TestClient(app)


def gestor() -> TestClient:
    n = navegador()
    corpo = {"nome": "Ana", "login": "ana@loja", "senha": "senha-da-ana"}
    assert n.post("/api/conta-inicial", json=corpo).status_code == 200
    return n


def gravar(n: TestClient, publicado=True, versao=None, **periodo):
    turnos = [t.model_dump() for t in plano({"manha": [1] * 7}).turnos]
    escala = {f"p{i}": {str(dia(i)): {"turno": "manha", "funcao": "Geral"}} for i in range(2)}
    dados = {"inicio": str(SEGUNDA), "semanas": 1, "resultado": {"atribuicoes": escala, "ajustes": {}}, **periodo}
    return n.post(
        "/api/dados",
        json={
            "equipes": [{"id": "e1", "versao": versao, "dados": {**EQUIPE_, "turnos": turnos}}],
            "periodos": [
                {
                    "id": "s1",
                    "equipe": "e1",
                    "versao": versao,
                    "inicio": str(SEGUNDA),
                    "publicado": publicado,
                    "dados": dados,
                }
            ],
        },
    )


def colaborador(g: TestClient, qual="p0") -> TestClient:
    chave = g.post("/api/convites", json={"nome": "Bia", "equipe": "e1", "pessoa": qual}).json()["chave"]
    n = navegador()
    assert n.post("/api/convite", json={"chave": chave}).json() == {
        "nome": "Bia",
        "papel": "colaborador",
        "login": None,
    }
    aceite = {"chave": chave, "login": f"bia-{qual}", "senha": "senha-da-bia"}
    assert n.post("/api/convite/aceitar", json=aceite).status_code == 200
    assert n.post("/api/convite/aceitar", json=aceite).status_code == 404  # vale uma vez só
    return n


def test_sem_conta_nenhuma_o_programa_e_livre_e_depois_fecha():
    n = navegador()
    assert n.get("/api/regras").status_code == 200
    assert n.get("/api/sessao").json() == {"contas": True, "primeira": True, "eu": None}
    assert n.get("/api/dados").status_code == 401  # livre para calcular, não para guardar
    gestor()
    for caminho in ("regras", "dados", "contas", "exemplos", "copia-do-banco", "minha-escala", "versao"):
        assert n.get(f"/api/{caminho}").status_code == 401, caminho
    assert n.post("/api/conta-inicial", json={"nome": "X", "login": "xis", "senha": "12345678"}).status_code == 409


def test_colaborador_so_alcanca_a_propria_escala():
    g = gestor()
    gravar(g)
    b = colaborador(g)
    recebido = b.get("/api/minha-escala")
    assert [list(p["atribuicoes"]) for p in recebido.json()["periodos"]] == [["p0"]]
    assert recebido.json()["periodos"][0]["numeros"]["dias"] == 1
    assert "p1" not in recebido.text and "Pessoa 1" not in recebido.text
    livres = {"/api/minha-escala", "/api/senha", *(f"/api/{x}" for x in contas.LIVRES)}
    rotas = [(m, r.path) for r in contas.rotas.routes + app.routes for m in getattr(r, "methods", None) or ()]
    da_api = {(m, r) for m, r in rotas if r.startswith("/api/") and r not in livres and m in ("GET", "POST")}
    assert len(da_api) > 15
    for metodo, rota in da_api:
        assert b.request(metodo, rota, json={}).status_code == 403, rota


def test_rascunho_nao_aparece_para_o_colaborador():
    g = gestor()
    gravar(g, publicado=False)
    assert colaborador(g).get("/api/minha-escala").json()["periodos"] == []


def test_mes_travado_mostra_a_equipe_como_era():
    g = gestor()
    velha = {**EQUIPE_, "turnos": [{"id": "manha", "nome": "Antiga", "inicio": "07:00", "fim": "16:00"}]}
    gravar(g, propria=velha)
    turno = colaborador(g).get("/api/minha-escala").json()["periodos"][0]["plano"]["turnos"][0]
    assert turno["nome"] == "Antiga"


def test_quem_grava_por_cima_do_outro_e_avisado():
    g = gestor()
    assert gravar(g).json() == {"versao": 1}
    assert gravar(g, versao=1).json() == {"versao": 2}
    assert gravar(g, versao=1).status_code == 409
    assert g.get("/api/dados").json()["versao"] == 2
    # Conflito num item não deixa o outro gravado pela metade.
    corpo = {"equipes": [{"id": "e2", "dados": {}}, {"id": "e1", "versao": 1, "dados": {}}]}
    assert g.post("/api/dados", json=corpo).status_code == 409
    assert [e["id"] for e in g.get("/api/dados").json()["equipes"]] == ["e1"]


def test_apagar_o_ultimo_periodo_apaga_a_equipe():
    g = gestor()
    gravar(g)
    g.post("/api/dados", json={"apagar": ["s1"]})
    lido = g.get("/api/dados").json()
    assert lido["equipes"] == lido["periodos"] == []


def test_senha_errada_cansa_e_a_certa_entra():
    gestor()
    n = navegador()
    certa, errada = ({"login": "ANA@loja", "senha": s} for s in ("senha-da-ana", "outra-coisa"))
    assert n.post("/api/entrar", json=errada).status_code == 401
    assert n.post("/api/entrar", json=certa).status_code == 200
    assert n.get("/api/sessao").json()["eu"]["papel"] == "gestor"
    n.post("/api/sair")
    assert n.get("/api/sessao").json()["eu"] is None
    assert [n.post("/api/entrar", json=errada).status_code for _ in range(6)] == [401] * 5 + [429]
    assert n.post("/api/entrar", json=certa).status_code == 429


def test_trocar_a_senha_derruba_as_outras_entradas():
    g = gestor()
    outro = navegador()
    outro.post("/api/entrar", json={"login": "ana@loja", "senha": "senha-da-ana"})
    assert g.post("/api/senha", json={"atual": "errada", "nova": "nova-senha"}).status_code == 422
    assert g.post("/api/senha", json={"atual": "senha-da-ana", "nova": "curta"}).status_code == 422
    assert g.post("/api/senha", json={"atual": "senha-da-ana", "nova": "nova-senha"}).status_code == 200
    assert g.get("/api/dados").status_code == 200 and outro.get("/api/dados").status_code == 401


def test_link_de_senha_nova_para_quem_esqueceu():
    g = gestor()
    gravar(g)
    b = colaborador(g)
    conta = next(c for c in g.get("/api/contas").json()["contas"] if c["papel"] == "colaborador")
    chave = g.post("/api/convites", json={"conta": conta["id"]}).json()["chave"]
    n = navegador()
    assert n.post("/api/convite", json={"chave": chave}).json()["login"] == "bia-p0"
    n.post("/api/convite/aceitar", json={"chave": chave, "senha": "outra-senha"})
    assert n.get("/api/minha-escala").status_code == 200 and b.get("/api/minha-escala").status_code == 401


def test_o_ultimo_gestor_nao_se_apaga():
    g = gestor()
    gravar(g)
    b = colaborador(g)
    por_papel = {c["papel"]: c["id"] for c in g.get("/api/contas").json()["contas"]}
    assert g.post(f"/api/contas/{por_papel['gestor']}/apagar").status_code == 409
    assert g.post(f"/api/contas/{por_papel['colaborador']}/apagar").status_code == 200
    assert b.get("/api/minha-escala").status_code == 401


def test_convite_aparece_na_lista_e_pode_ser_cancelado():
    g = gestor()
    gravar(g)
    chaves = [
        g.post("/api/convites", json=dados).json()["chave"]
        for dados in ({"nome": "Bia", "equipe": "e1", "pessoa": "p0"}, {"nome": "Caio", "papel": "gestor"})
    ]
    abertos = g.get("/api/contas").json()["convites"]
    assert [(v["nome"], v["papel"]) for v in abertos] == [("Bia", "colaborador"), ("Caio", "gestor")]
    assert not {v["id"] for v in abertos} & set(chaves)  # o código da lista não abre a conta
    for v in abertos:
        assert g.post(f"/api/convites/{v['id']}/apagar").status_code == 200
    assert g.get("/api/contas").json()["convites"] == []
    assert [navegador().post("/api/convite", json={"chave": x}).status_code for x in chaves] == [404, 404]


def test_nome_e_usuario_da_conta_mudam():
    g = gestor()
    gravar(g)
    colaborador(g)
    ids = {c["papel"]: c["id"] for c in g.get("/api/contas").json()["contas"]}
    novo = {"nome": "Ana Lima", "login": "ana"}
    assert g.post(f"/api/contas/{ids['gestor']}", json=novo).status_code == 200
    assert g.get("/api/sessao").json()["eu"] == {"id": ids["gestor"], "papel": "gestor", **novo}
    assert navegador().post("/api/entrar", json={"login": "ana", "senha": "senha-da-ana"}).status_code == 200
    assert g.post(f"/api/contas/{ids['colaborador']}", json={"nome": "Bia", "login": "ANA"}).status_code == 422
    assert g.post(f"/api/contas/{ids['colaborador']}", json={"nome": "Bia", "login": "b b"}).status_code == 422
    assert g.post("/api/contas/nenhuma", json={"nome": "X", "login": "xis"}).status_code == 404


def test_apagar_tudo_pede_a_senha_e_nao_deixa_nada():
    g = gestor()
    gravar(g)
    b = colaborador(g)
    g.post("/api/convites", json={"nome": "Caio", "papel": "gestor"})
    assert b.post("/api/apagar-tudo", json={"senha": "senha-da-bia"}).status_code == 403
    assert g.post("/api/apagar-tudo", json={"senha": "errada-errada"}).status_code == 422
    assert len(g.get("/api/dados").json()["periodos"]) == 1
    assert g.post("/api/apagar-tudo", json={"senha": "senha-da-ana"}).status_code == 200
    with banco.abrir() as c:
        tabelas = ("contas", "sessoes", "convites", "equipes", "periodos")
        assert [c.execute(f"select count(*) from {t}").fetchone()[0] for t in tabelas] == [0] * 5
    assert b"Pessoa 1" not in banco.caminho().read_bytes()
    assert navegador().get("/api/sessao").json() == {"contas": True, "primeira": True, "eu": None}


def test_a_copia_abre_e_nao_leva_entradas_nem_convites(tmp_path):
    g = gestor()
    gravar(g)
    g.post("/api/convites", json={"nome": "Bia", "equipe": "e1", "pessoa": "p0"})
    arquivo = tmp_path / "copia.db"
    arquivo.write_bytes(g.get("/api/copia-do-banco").content)
    c = sqlite3.connect(arquivo)
    contagem = [
        c.execute(f"select count(*) from {t}").fetchone()[0] for t in ("periodos", "contas", "sessoes", "convites")
    ]
    assert contagem == [1, 1, 0, 0]


def test_nem_senha_nem_chave_ficam_escritas_no_arquivo():
    g = gestor()
    gravar(g)
    chave = g.post("/api/convites", json={"nome": "Bia", "equipe": "e1", "pessoa": "p0"}).json()["chave"]
    bruto = banco.caminho().read_bytes()
    for segredo in ("senha-da-ana", chave, g.cookies[contas.BISCOITO]):
        assert segredo.encode() not in bruto


def test_pedido_de_outro_site_e_recusado():
    g = gestor()
    resposta = g.post("/api/dados", json={}, headers={"sec-fetch-site": "cross-site"})
    assert resposta.status_code == 403


def test_demonstracao_nao_tem_conta_nem_arquivo(monkeypatch):
    monkeypatch.setenv("ESCALA_DEMONSTRACAO", "1")
    n = navegador()
    assert n.get("/api/sessao").json() == {"contas": False, "primeira": False, "eu": None}
    assert n.get("/api/regras").status_code == 200
    monkeypatch.delenv("ESCALA_DEMONSTRACAO")
    assert not banco.caminho().exists()
