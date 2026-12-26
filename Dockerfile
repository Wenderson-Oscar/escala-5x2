# A página
FROM node:24-alpine AS pagina
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# O servidor, que também entrega a página
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.12 /uv /bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable
COPY --from=pagina /web/dist ./web
# Contas e escalas ficam em /dados: monte um volume ali, ou elas somem com o contêiner
RUN useradd --system escala && install -d -o escala /dados
USER escala
VOLUME /dados
ENV PATH=/app/.venv/bin:$PATH HOST=0.0.0.0 PORT=5252 ESCALA_WEB=/app/web ESCALA_BANCO=/dados/escala.db
EXPOSE 5252
HEALTHCHECK --interval=30s --start-period=10s \
  CMD ["python", "-c", "import os, urllib.request as u; u.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/saude')"]
CMD ["escala"]
