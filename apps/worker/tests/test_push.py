"""Notificações push: cifra (RFC 8291), assinatura VAPID (RFC 8292) e a rodada de envio contra o banco de teste."""

from __future__ import annotations

import json
import os

import psycopg
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from saracura_worker import push
from saracura_worker.push import _hkdf, _pub_bytes, b64u, b64u_dec

# Vetor de teste do Apêndice A da RFC 8291
RFC = {
    "texto": b"When I grow up, I want to be a watermelon",
    "as_priv": "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
    "ua_pub": "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    "auth": "BTBZMqHH6r4Tts7J_aSIgg",
    "salt": "DGv6ra1nlYgDCS1FRnbzlw",
    "saida": "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqK"
             "K6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
}


def _decifrar(corpo: bytes, ua: ec.EllipticCurvePrivateKey, auth: str) -> bytes:
    """O que o navegador faz ao receber: serve de prova de que a cifra é a do padrão."""
    salt, idlen = corpo[:16], corpo[20]
    as_pub = corpo[21:21 + idlen]
    ecdh = ua.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub))
    ikm = _hkdf(b64u_dec(auth), ecdh, b"WebPush: info\x00" + _pub_bytes(ua) + as_pub, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    claro = AESGCM(cek).decrypt(nonce, corpo[21 + idlen:], None)
    assert claro.endswith(b"\x02")
    return claro[:-1]


def test_cifra_bate_com_o_vetor_da_rfc_8291():
    chave = push._chave_privada(RFC["as_priv"])
    saida = push.cifrar(RFC["texto"], RFC["ua_pub"], RFC["auth"], chave=chave, salt=b64u_dec(RFC["salt"]))
    assert b64u(saida) == RFC["saida"]


def test_cifra_volta_ao_texto_no_navegador():
    ua = ec.generate_private_key(ec.SECP256R1())
    auth = b64u(os.urandom(16))
    texto = json.dumps({"title": "Petrópolis (RJ) em alerta"}, ensure_ascii=False).encode()
    corpo = push.cifrar(texto, b64u(_pub_bytes(ua)), auth)
    assert _decifrar(corpo, ua, auth) == texto


def test_vapid_assina_com_a_chave_do_saracura():
    priv = ec.generate_private_key(ec.SECP256R1())
    pub = b64u(_pub_bytes(priv))
    d = b64u(priv.private_numbers().private_value.to_bytes(32, "big"))
    cab = push.vapid("https://fcm.googleapis.com/fcm/send/abc", push._chave_privada(d), pub, "mailto:x@ex.br")
    t, k = cab.removeprefix("vapid t=").split(", k=")
    assert k == pub
    h, c, s = t.split(".")
    claims = json.loads(b64u_dec(c))
    assert claims["aud"] == "https://fcm.googleapis.com" and claims["sub"] == "mailto:x@ex.br"
    sig = b64u_dec(s)
    der = encode_dss_signature(int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big"))
    priv.public_key().verify(der, f"{h}.{c}".encode(), ec.ECDSA(hashes.SHA256()))  # levanta se não bater


def test_mensagens_curtas_e_com_link(monkeypatch):
    monkeypatch.setenv("SARACURA_SITE_URL", "https://saracura.app.br/")
    m = push.mensagem_cidadao("Petrópolis", "RJ", "petropolis-rj", "alerta_maximo", "atencao")
    assert m["title"] == "Petrópolis (RJ) em alerta máximo"
    assert m["body"].startswith("Passou de atenção para alerta máximo.")
    assert m["url"] == "https://saracura.app.br/petropolis-rj"
    e = push.mensagem_equipe("DC Petrópolis", "Rio subiu", "Régua em 300 cm", "/painel/sala?m=x", "alerta", 7)
    assert e["body"] == "Régua em 300 cm · DC Petrópolis" and e["tag"] == "evt-7"


def test_sem_chaves_o_envio_fica_desligado(monkeypatch):
    monkeypatch.delenv("VAPID_PUBLIC_KEY", raising=False)
    monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
    assert push.config() is None


# ---------------------------------------------------------------------------
# Rodada de envio contra o banco (migration 39)
# ---------------------------------------------------------------------------
DB_URL = os.environ.get("SARACURA_TEST_DATABASE_URL")
precisa_banco = pytest.mark.skipif(not DB_URL, reason="SARACURA_TEST_DATABASE_URL não definida")
IBGE = "3303906"


@pytest.fixture
def conn():
    with psycopg.connect(DB_URL) as c:
        with c.cursor() as cur:
            cur.execute("select to_regprocedure('private.push_cidadao_pendentes()') is not null")
            if not cur.fetchone()[0]:
                pytest.skip("migration 39 não aplicada")
            cur.execute("select 1 from municipalities where ibge_code = %s", (IBGE,))
            if not cur.fetchone():
                pytest.skip("banco sem o município de exemplo (rode o 10_smoke.sql)")
            cur.execute("delete from push_cidadao")
            cur.execute("delete from private.push_estado")
            for i in range(3):
                cur.execute("select push_inscrever(%s, %s, %s, %s)",
                            (f"https://fcm.googleapis.com/fcm/send/t{i}", "B" + "A" * 86, "a" * 22, IBGE))
        c.commit()
        yield c
        with c.cursor() as cur:
            cur.execute("delete from push_cidadao")
            cur.execute("delete from external_alerts where codigo_externo = 'push-teste'")
        c.commit()


@precisa_banco
def test_rodada_avisa_uma_vez_e_limpa_endereco_expirado(conn):
    enviados: list[push.Envio] = []

    def entregar(e: push.Envio) -> int:
        enviados.append(e)
        return {"t0": 201, "t1": 410}.get(e.endpoint.rsplit("/", 1)[1], 500)

    # 1ª rodada: só grava o nível de agora
    assert push.enviar(conn, entregar)["cidadao"] == 0 and not enviados
    with conn.cursor() as cur:
        cur.execute("update private.push_estado set nivel = 'normal', avisado = null")
        cur.execute("insert into external_alerts (provedor, codigo_externo, evento, severidade, inicio, fim, ibge_codes) "
                    "values ('inmet', 'push-teste', 'Tempestade', 'alerta_maximo', now() - interval '1 hour', "
                    "now() + interval '1 hour', %s)", ([IBGE],))
    conn.commit()

    r = push.enviar(conn, entregar)
    assert r["cidadao"] == 1 and len(enviados) == 3
    assert enviados[0].mensagem["title"].endswith("em alerta máximo")
    with conn.cursor() as cur:
        cur.execute("select endpoint, falhas, enviado_em is not null from push_cidadao order by endpoint")
        linhas = cur.fetchall()
    # t0 entregue, t1 expirado (410) saiu, t2 falhou e conta
    assert [(e.rsplit("/", 1)[1], f, ok) for e, f, ok in linhas] == [("t0", 0, True), ("t2", 1, False)]

    enviados.clear()
    assert push.enviar(conn, entregar)["cidadao"] == 0 and not enviados  # não repete


@precisa_banco
def test_teste_vai_so_para_quem_acabou_de_ativar(conn):
    with conn.cursor() as cur:
        cur.execute("update push_cidadao set criado_em = now() - interval '2 hours' "
                    "where endpoint like '%%/t1' or endpoint like '%%/t2'")
    conn.commit()
    enviados: list[push.Envio] = []
    assert push.enviar_teste(conn, lambda e: enviados.append(e) or 201) == 1
    assert [e.endpoint.rsplit("/", 1)[1] for e in enviados] == ["t0"]
