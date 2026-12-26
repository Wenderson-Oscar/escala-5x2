import pytest


@pytest.fixture(autouse=True)
def banco_so_do_teste(tmp_path, monkeypatch):
    monkeypatch.setenv("ESCALA_BANCO", str(tmp_path / "escala.db"))
    monkeypatch.delenv("ESCALA_DEMONSTRACAO", raising=False)
