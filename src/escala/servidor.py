"""A API e a página. Aqui o servidor só calcula; o que ele guarda está em `contas.py`."""

from __future__ import annotations

import argparse
import asyncio
import base64
import binascii
import json
import mimetypes
import os
import queue
import threading
from datetime import date
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import banco, contas, exemplos, lei, planilha
from .auditoria import conferir, diagnosticar, problemas_se
from .em_ordem import escalar_em_ordem, melhor_partida
from .modelos import Atribuicoes, Plano, Posto, Regras
from .solver import Progresso, SemSolucao, resolver, tempo_de_calculo

TAMANHO_MAXIMO = 3_000_000
TAMANHO_DO_ANO = 40_000_000  # /api/dados, na primeira vez que um ano de uma equipe grande é gravado
SIMULTANEOS = int(os.environ.get("ESCALA_CALCULOS", "2"))
SEGUNDOS_MAX = float(os.environ.get("ESCALA_SEGUNDOS_MAX", "180"))
WEB = Path(os.environ.get("ESCALA_WEB", Path(__file__).parents[2] / "web" / "dist"))

mimetypes.add_type("image/webp", ".webp")  # a imagem enxuta do contêiner não conhece

app = FastAPI(title="Escala 5x2", docs_url="/api/docs", openapi_url="/api/openapi.json")
vagas = threading.BoundedSemaphore(SIMULTANEOS)
em_andamento: dict[str, threading.Event] = {}


@app.middleware("http")
async def limitar_tamanho(request: Request, seguir):
    tamanho = request.headers.get("content-length", "0")
    maximo = TAMANHO_DO_ANO if request.url.path == "/api/dados" else TAMANHO_MAXIMO
    if request.method == "POST" and (not tamanho.isdigit() or int(tamanho) > maximo):
        return JSONResponse({"erro": "O arquivo é grande demais."}, 413)
    # Fora do laço do servidor: ler o banco pode esperar outra gravação acabar.
    return await run_in_threadpool(contas.barrar, request) or await seguir(request)


@app.exception_handler(contas.Recusa)
async def recusar(_: Request, erro: contas.Recusa):
    return JSONResponse({"erro": erro.texto}, erro.codigo)


@app.exception_handler(RequestValidationError)
async def explicar(_: Request, erro: RequestValidationError):
    primeiro = erro.errors()[0]
    onde = " > ".join(str(p + 1 if isinstance(p, int) else p) for p in primeiro["loc"] if p not in ("body", "plano"))
    texto = primeiro["msg"].removeprefix("Value error, ")
    return JSONResponse({"erro": f"{onde}: {texto}" if onde else texto}, 422)


class ComEscala(BaseModel):
    plano: Plano
    atribuicoes: Atribuicoes = {}


class PedidoDeCalculo(BaseModel):
    id: str = Field(min_length=8, max_length=64)
    plano: Plano
    segundos: float | None = Field(default=None, ge=1, le=300)  # None = pelo tamanho da escala
    # Um de vários meses seguidos: metade do tempo por mês, para o ano não demorar demais.
    lote: bool = False
    # O que foi mudado à mão: posto, ou null para folga.
    ajustes: dict[str, dict[date, Posto | None]] = {}


class PedidoDeOpcoes(ComEscala):
    data: date
    pessoa: str | None = None
    posto: Posto | None = None


@app.get("/api/saude")
def saude() -> dict:
    return {"ok": True}


@app.get("/api/regras")
def regras() -> dict:
    return {"campos": lei.CAMPOS, "padrao": Regras().model_dump()}


@app.get("/api/exemplos")
def listar_exemplos() -> list[dict]:
    return [{"id": k, "nome": nome, "resumo": resumo} for k, (nome, resumo, _) in exemplos.FABRICAS.items()]


@app.get("/api/exemplos/{chave}")
def abrir_exemplo(chave: str) -> dict:
    if chave not in exemplos.FABRICAS:
        raise HTTPException(404)
    bruto = exemplos.montar(chave, date.today())
    plano = Plano(**bruto)
    return {
        "plano": plano.model_dump(mode="json"),
        "atribuicoes": exemplos.pronta(chave, plano),
        "em_ordem": conferir(plano, plano.recortar(escalar_em_ordem(plano)))["resumo"],
    }


@app.post("/api/diagnostico")
def diagnostico(plano: Plano) -> dict:
    return diagnosticar(plano)


@app.post("/api/conferir")
def conferencia(pedido: ComEscala) -> dict:
    return conferir(pedido.plano, pedido.atribuicoes)


@app.post("/api/opcoes")
def opcoes(pedido: PedidoDeOpcoes) -> list[dict]:
    """Com `pessoa`, o que cada turno quebraria naquele dia. Com `posto`, quem pode ocupá-lo."""
    plano, escala, dia = pedido.plano, pedido.atribuicoes, pedido.data
    if pedido.pessoa:
        p = next((p for p in plano.pessoas if p.id == pedido.pessoa), None)
        if p is None:
            raise HTTPException(404)
        pedidos = plano.pedidos(dia)
        postos = [Posto(turno=t.id, funcao=f) for t in plano.turnos for f in p.funcoes]
        # Primeiro o que é pedido no dia; o resto só aparece se nada for pedido para as funções da pessoa.
        postos = [x for x in postos if (x.turno, x.funcao) in pedidos] or postos
        return [{"posto": x.model_dump(), "problemas": problemas_se(plano, escala, p, dia, x)} for x in postos]
    if pedido.posto is None:
        raise HTTPException(422)
    livres = [
        {"pessoa": p.id, "problemas": problemas_se(plano, escala, p, dia, pedido.posto)}
        for p in plano.pessoas
        if pedido.posto.funcao in p.funcoes and dia not in escala.get(p.id, {})
    ]
    return sorted(livres, key=lambda i: len(i["problemas"]))


@app.post("/api/calcular")
async def calcular(pedido: PedidoDeCalculo) -> StreamingResponse:
    """Uma linha JSON por novidade: progresso enquanto calcula e o resultado no fim."""
    avisos: queue.SimpleQueue = queue.SimpleQueue()
    parar = threading.Event()
    plano = pedido.plano

    def trabalhar() -> None:
        try:
            while not vagas.acquire(timeout=0.5):
                if parar.is_set():
                    return
                avisos.put({"tipo": "fila"})
            try:
                segundos = min(pedido.segundos or tempo_de_calculo(plano) / (2 if pedido.lote else 1), SEGUNDOS_MAX)
                em_ordem = escalar_em_ordem(plano)
                partida = conferir(plano, plano.recortar(em_ordem))
                avisos.put({"tipo": "comeco", "limite": segundos})
                avisos.put({"tipo": "progresso", "segundos": 0, "faltas": partida["resumo"]["vazios"]})

                def avisar(p: Progresso) -> None:
                    avisos.put({"tipo": "progresso", "segundos": p.segundos, "faltas": p.faltas})

                achado = resolver(
                    plano,
                    segundos=segundos,
                    partida=melhor_partida(plano, em_ordem),
                    ajustes=pedido.ajustes,
                    avisar=avisar,
                    parar=parar,
                )
                escala = {
                    p: {d.isoformat(): x.model_dump() for d, x in postos.items()}
                    for p, postos in achado.atribuicoes.items()
                }
                avisos.put(
                    {
                        "tipo": "resultado",
                        "atribuicoes": escala,
                        "otima": achado.otima,
                        "segundos": achado.segundos,
                        "em_ordem": partida["resumo"],
                    }
                )
            finally:
                vagas.release()
        except SemSolucao as erro:
            avisos.put({"tipo": "erro", "erro": str(erro)})
        except Exception:
            avisos.put({"tipo": "erro", "erro": "O cálculo falhou. Tente de novo."})
            raise
        finally:
            avisos.put(None)

    async def linhas():
        em_andamento[pedido.id] = parar
        threading.Thread(target=trabalhar, daemon=True).start()
        try:
            while True:
                try:
                    aviso = avisos.get_nowait()
                except queue.Empty:
                    await asyncio.sleep(0.05)
                    continue
                if aviso is None:
                    return
                yield json.dumps(aviso, ensure_ascii=False) + "\n"
        finally:
            parar.set()  # quem fechou a página não deixa cálculo rodando
            em_andamento.pop(pedido.id, None)

    return StreamingResponse(
        linhas(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    )


@app.post("/api/parar/{id_}")
async def parar_calculo(id_: str) -> dict:
    if evento := em_andamento.get(id_):
        evento.set()
    return {"ok": True}


def _csv(texto: str, nome: str) -> Response:
    return Response(
        texto.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )


@app.get("/api/modelo-equipe.csv")
def baixar_modelo(turno: Annotated[list[str], Query(max_length=12)] = []) -> Response:  # noqa: B006
    return _csv(planilha.modelo(turno), "modelo-equipe.csv")


class PedidoDeImportacao(BaseModel):
    # O arquivo em base64: o navegador não precisa adivinhar o alfabeto dele.
    arquivo: str
    turnos: dict[str, str] = {}


@app.post("/api/importar")
def importar(pedido: PedidoDeImportacao):
    try:
        return planilha.importar(base64.b64decode(pedido.arquivo, validate=True), pedido.turnos)
    except (planilha.ErroNoArquivo, binascii.Error) as erro:
        return JSONResponse({"erro": str(erro)}, 422)


@app.post("/api/exportar")
def exportar(pedido: ComEscala) -> Response:
    faltas = conferir(pedido.plano, pedido.atribuicoes)["faltas"]
    return _csv(planilha.exportar(pedido.plano, pedido.atribuicoes, faltas), "escala.csv")


app.include_router(contas.rotas)
if WEB.is_dir():
    app.mount("/", StaticFiles(directory=WEB, html=True), name="web")


def main() -> None:
    import uvicorn

    p = argparse.ArgumentParser(description="Abre a Escala 5x2 no navegador.")
    p.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"))
    p.add_argument("--porta", type=int, default=int(os.environ.get("PORT", "5252")))
    args = p.parse_args()
    if not WEB.is_dir():
        print("A página ainda não foi montada. Rode `npm start`, que monta e abre.")
    guarda = banco.caminho()
    print(f"Dados em {guarda}" if guarda else "Modo de demonstração: sem contas, os planos ficam no navegador.")
    print(f"Escala 5x2 em http://localhost:{args.porta}")
    uvicorn.run(app, host=args.host, port=args.porta, log_level="warning")


if __name__ == "__main__":
    main()
