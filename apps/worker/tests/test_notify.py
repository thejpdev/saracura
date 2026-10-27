"""Envio da fila de e-mails (migration 16) contra o banco de teste."""

from __future__ import annotations

import os

import psycopg
import pytest

from saracura_worker import notify

DB_URL = os.environ.get("SARACURA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="SARACURA_TEST_DATABASE_URL não definida")

ORG = "00000000-0000-0000-0000-0000000000aa"


@pytest.fixture
def conn():
    with psycopg.connect(DB_URL) as c:
        with c.cursor() as cur:
            cur.execute("delete from organizations where id = %s", (ORG,))
            cur.execute("update notifications set status = 'falhou' where status = 'pendente'")  # isola o teste
            cur.execute("insert into organizations (id, nome, kind, slug) values (%s, 'Teste e-mail', 'prefeitura', "
                        "'teste-email')", (ORG,))
            for destino, idade in [("a@ex.gov.br", "1 minute"), ("b@ex.gov.br", "1 minute"), ("velho@ex.gov.br", "3 hours")]:
                cur.execute(
                    "insert into notifications (org_id, canal, destino, template, assunto, corpo, link, criado_em) "
                    "values (%s, 'email', %s, 'nivel_subiu', '[ALERTA] Cidade (UF)', 'Linha 1\nLinha <2>', "
                    "'/painel', now() - %s::interval)",
                    (ORG, destino, idade),
                )
        c.commit()
        yield c
        with c.cursor() as cur:
            cur.execute("delete from organizations where id = %s", (ORG,))
        c.commit()


def _status(conn):
    with conn.cursor() as cur:
        cur.execute("select destino, status, tentativas from notifications where org_id = %s order by destino", (ORG,))
        return cur.fetchall()


def test_envia_pendentes_e_descarta_velhos(conn, monkeypatch):
    monkeypatch.setenv("SARACURA_SITE_URL", "https://saracura.exemplo")
    enviados = []

    def sender(payload):
        if payload["to"] == ["b@ex.gov.br"]:
            raise RuntimeError("Resend 500")
        enviados.append(payload)

    assert notify.send_pending(conn, sender=sender) == 1
    assert enviados[0]["subject"] == "[ALERTA] Cidade (UF)"
    assert "https://saracura.exemplo/painel" in enviados[0]["text"]
    assert "Linha &lt;2&gt;" in enviados[0]["html"]
    assert _status(conn) == [("a@ex.gov.br", "enviado", 0), ("b@ex.gov.br", "pendente", 1),
                             ("velho@ex.gov.br", "falhou", 0)]


def test_sem_chave_do_resend_marca_falha(conn, monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    assert notify.send_pending(conn) == 0
    assert {s for _, s, _ in _status(conn)} == {"falhou"}
