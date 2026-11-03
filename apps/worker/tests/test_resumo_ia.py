"""Resumo das ocorrências por IA (migration 34): leitura da resposta e gravação no banco de teste."""

from __future__ import annotations

import os

import psycopg
import pytest

from saracura_worker import resumo_ia

DB_URL = os.environ.get("SARACURA_TEST_DATABASE_URL")
ORG = "00000000-0000-0000-0000-0000000000ab"
IBGE = "9999001"

RESPOSTA = """RESUMO: Chove forte em Cidade Teste, que está em **alerta**. Há 120 pessoas em 2 setores.
PASSOS:
- Abrir o abrigo da escola
2. Avisar a equipe de plantão
"""


def test_interpretar_separa_resumo_e_passos():
    resumo, passos = resumo_ia.interpretar(RESPOSTA)
    assert resumo == "Chove forte em Cidade Teste, que está em alerta. Há 120 pessoas em 2 setores."
    assert passos == ["Abrir o abrigo da escola", "Avisar a equipe de plantão"]


def test_interpretar_limita_tamanho_e_quantidade():
    longo = "RESUMO: " + "palavra " * 200 + "\nPASSOS:\n" + "\n".join(f"- passo {i}" for i in range(9))
    resumo, passos = resumo_ia.interpretar(longo)
    assert len(resumo) <= resumo_ia.MAX_RESUMO and resumo.endswith("…")
    assert len(passos) == resumo_ia.MAX_PASSOS


def test_interpretar_sem_resumo_e_erro():
    with pytest.raises(ValueError):
        resumo_ia.interpretar("Não consigo ajudar com isso.")


def test_prompt_leva_os_dados_e_as_regras():
    p = resumo_ia.montar_prompt({"municipio": {"nome": "Cidade Teste"}})
    assert "Cidade Teste" in p and "não invente" in p and "RESUMO:" in p


def test_sem_chave_nao_gera(monkeypatch):
    for v in ("GEMINI_API_KEY", "CLOUDFLARE_AI_ACCOUNT_ID", "CLOUDFLARE_AI_TOKEN"):
        monkeypatch.delenv(v, raising=False)

    class Cur:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def execute(self, *a):
            pass

        def fetchone(self):
            return (True,)

    class Conn:
        def cursor(self):
            return Cur()

    assert resumo_ia.gerar_pendentes(Conn()) == 0


@pytest.fixture
def conn():
    if not DB_URL:
        pytest.skip("SARACURA_TEST_DATABASE_URL não definida")
    with psycopg.connect(DB_URL) as c:
        with c.cursor() as cur:
            cur.execute("delete from organizations where id = %s", (ORG,))
            cur.execute("update incidents set status = 'encerrada' where status <> 'encerrada'")  # isola o teste
            cur.execute(
                "insert into municipalities (ibge_code, nome, uf, slug, geom) values "
                "(%s, 'Cidade Teste', 'SP', 'cidade-teste-sp', "
                " st_multi(st_makeenvelope(-45.1, -23.5, -45.0, -23.4, 4326))) on conflict do nothing",
                (IBGE,),
            )
            cur.execute("insert into organizations (id, nome, kind, slug) values (%s, 'Teste IA', 'prefeitura', "
                        "'teste-ia')", (ORG,))
            cur.execute("insert into incidents (org_id, ibge_code, titulo, nivel) "
                        "values (%s, %s, 'Chuva em Cidade Teste (alerta)', 'alerta') returning id", (ORG, IBGE))
            inc = cur.fetchone()[0]
            cur.execute("insert into incident_actions (incident_id, item_id, texto) values "
                        "(%s, 'alerta:1', 'Abrir o abrigo da escola')", (inc,))
        c.commit()
        yield c, inc
        with c.cursor() as cur:
            cur.execute("delete from organizations where id = %s", (ORG,))
        c.commit()


def test_grava_resumo_evento_e_nao_repete(conn):
    c, inc = conn
    prompts: list[str] = []

    def modelo(prompt: str) -> str:
        prompts.append(prompt)
        return RESPOSTA

    assert resumo_ia.gerar_pendentes(c, modelo=modelo) == 1
    assert "Abrir o abrigo da escola" in prompts[0] and "Cidade Teste" in prompts[0]
    with c.cursor() as cur:
        cur.execute("select status, resumo, passos, contexto -> 'municipio' ->> 'nome' "
                    "from incident_summaries where incident_id = %s", (inc,))
        status, resumo, passos, nome = cur.fetchone()
        assert status == "ok" and resumo.startswith("Chove forte") and len(passos) == 2 and nome == "Cidade Teste"
        cur.execute("select count(*) from incident_events where incident_id = %s and tipo = 'resumo_ia'", (inc,))
        assert cur.fetchone()[0] == 1
    # mesmo nível: não chama o modelo de novo
    assert resumo_ia.gerar_pendentes(c, modelo=modelo) == 0 and len(prompts) == 1
    # subiu de nível: novo resumo
    with c.cursor() as cur:
        cur.execute("update incidents set nivel = 'alerta_maximo' where id = %s", (inc,))
    c.commit()
    assert resumo_ia.gerar_pendentes(c, modelo=modelo) == 1


def test_falha_registra_e_tenta_de_novo_depois(conn):
    c, inc = conn

    def quebrado(_prompt: str) -> str:
        raise RuntimeError("Gemini 429: limite")

    assert resumo_ia.gerar_pendentes(c, modelo=quebrado) == 0
    with c.cursor() as cur:
        cur.execute("select status, tentativas, erro from incident_summaries where incident_id = %s", (inc,))
        status, tentativas, erro = cur.fetchone()
        assert status == "falhou" and tentativas == 1 and "429" in erro
    # antes de 10 minutos não tenta de novo
    assert resumo_ia.gerar_pendentes(c, modelo=lambda p: RESPOSTA) == 0
    with c.cursor() as cur:
        cur.execute("update incident_summaries set gerado_em = now() - interval '11 minutes' where incident_id = %s",
                    (inc,))
    c.commit()
    assert resumo_ia.gerar_pendentes(c, modelo=lambda p: RESPOSTA) == 1


def test_cloudflare_tem_preferencia(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "g")
    monkeypatch.setenv("CLOUDFLARE_AI_ACCOUNT_ID", "conta")
    monkeypatch.setenv("CLOUDFLARE_AI_TOKEN", "t")
    monkeypatch.delenv("SARACURA_IA_MODELO", raising=False)
    assert resumo_ia.configurado()
    assert resumo_ia._nome_modelo() == resumo_ia.MODELO_CLOUDFLARE
    monkeypatch.delenv("CLOUDFLARE_AI_TOKEN")
    assert resumo_ia._nome_modelo() == resumo_ia.MODELO_PADRAO


def test_cloudflare_le_a_resposta(monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_AI_ACCOUNT_ID", "conta")
    monkeypatch.setenv("CLOUDFLARE_AI_TOKEN", "t")
    monkeypatch.delenv("SARACURA_IA_MODELO", raising=False)
    visto = {}

    class R:
        status_code = 200

        def json(self):
            return {"success": True, "result": {"response": "RESUMO: ok\nPASSOS:\n- a"}}

    def post(url, **kw):
        visto["url"], visto["auth"] = url, kw["headers"]["Authorization"]
        return R()

    monkeypatch.setattr(resumo_ia.httpx, "post", post)
    assert resumo_ia._cloudflare("p").startswith("RESUMO")
    assert visto["url"].endswith("/accounts/conta/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast")
    assert visto["auth"] == "Bearer t"
