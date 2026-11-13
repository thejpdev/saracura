"""Notificações push (Web Push) para quem pediu: moradores na página do município e equipes no painel.

O banco diz o que enviar (migration 39): private.push_cidadao_pendentes() e private.push_equipe_pendentes().
Aqui só ciframos e entregamos. Cada navegador tem o próprio serviço de entrega (Google, Mozilla, Apple, Microsoft),
gratuito; o conteúdo vai cifrado de ponta a ponta (RFC 8291) e o pedido é assinado com a chave VAPID do Saracura
(RFC 8292), para o serviço saber que o envio veio de quem a pessoa autorizou.

Variáveis: VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY (gere com `npm run vapid`), SARACURA_SITE_URL para os links e
VAPID_SUBJECT (opcional, um "mailto:" de contato que o serviço de entrega pode usar se houver abuso).
Sem as chaves, o envio fica desligado e o resto do worker segue normal.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import struct
import time
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx
import psycopg
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

log = logging.getLogger("saracura.push")

NIVEL = {"atencao": "atenção", "alerta": "alerta", "alerta_maximo": "alerta máximo", "normal": "normal"}
# O que fazer, na mesma linha do LEVEL_HINT do site (packages/core)
DICA = {
    "alerta": "Chuva forte em área de risco. Fique atento a rachaduras, estalos e água barrenta, e saiba para onde ir.",
    "alerta_maximo": "Risco alto agora. Se você mora em área de risco, siga a Defesa Civil (199) e saia se for orientado.",
}
# Mais avisos que isso para o mesmo aparelho na mesma rodada viram um só (resumo), para não encher a tela
MAX_POR_RODADA = 3
TTL_S = 6 * 3600  # aviso que o aparelho não recebe em 6 h (desligado) é descartado pelo serviço de entrega


# ---------------------------------------------------------------------------
# Cifra e assinatura
# ---------------------------------------------------------------------------
def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def b64u_dec(text: str) -> bytes:
    text = text.strip()
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def _pub_bytes(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def cifrar(payload: bytes, p256dh: str, auth: str, *, chave: ec.EllipticCurvePrivateKey | None = None,
           salt: bytes | None = None) -> bytes:
    """Corpo cifrado no formato aes128gcm (RFC 8291 + RFC 8188), um registro só."""
    ua_pub = b64u_dec(p256dh)
    segredo = b64u_dec(auth)
    ua = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_pub)
    chave = chave or ec.generate_private_key(ec.SECP256R1())
    as_pub = _pub_bytes(chave)
    ecdh = chave.exchange(ec.ECDH(), ua)
    ikm = _hkdf(segredo, ecdh, b"WebPush: info\x00" + ua_pub + as_pub, 32)
    salt = salt or os.urandom(16)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    cifrado = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)  # 0x02: último (e único) registro
    return salt + struct.pack("!IB", 4096, len(as_pub)) + as_pub + cifrado


def _chave_privada(d_b64: str) -> ec.EllipticCurvePrivateKey:
    return ec.derive_private_key(int.from_bytes(b64u_dec(d_b64), "big"), ec.SECP256R1())


def vapid(endpoint: str, privada: ec.EllipticCurvePrivateKey, publica_b64: str, contato: str) -> str:
    """Cabeçalho Authorization com o JWT assinado (ES256) para o serviço de entrega deste endpoint."""
    u = urlsplit(endpoint)
    cab = b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    corpo = b64u(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600,
                             "sub": contato}, separators=(",", ":")).encode())
    entrada = f"{cab}.{corpo}".encode()
    r, s = decode_dss_signature(privada.sign(entrada, ec.ECDSA(hashes.SHA256())))
    assinatura = b64u(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={entrada.decode()}.{assinatura}, k={publica_b64}"


# ---------------------------------------------------------------------------
# Entrega
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class Envio:
    endpoint: str
    p256dh: str
    auth: str
    mensagem: dict  # title, body, url, tag


# Devolve o status HTTP do serviço de entrega (201 = entregue para envio)
Entregador = Callable[[Envio], int]


@dataclass
class Config:
    publica: str
    privada: ec.EllipticCurvePrivateKey
    contato: str


def config() -> Config | None:
    pub, priv = os.environ.get("VAPID_PUBLIC_KEY", "").strip(), os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    if not pub or not priv:
        return None
    contato = os.environ.get("VAPID_SUBJECT", "").strip() or "mailto:contato@saracura.app.br"
    return Config(pub, _chave_privada(priv), contato)


def _entregador(cfg: Config, client: httpx.Client) -> Entregador:
    def entregar(e: Envio) -> int:
        corpo = cifrar(json.dumps(e.mensagem, ensure_ascii=False).encode(), e.p256dh, e.auth)
        r = client.post(e.endpoint, content=corpo, timeout=15, headers={
            "Authorization": vapid(e.endpoint, cfg.privada, cfg.publica, cfg.contato),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(TTL_S),
            "Urgency": "high",
        })
        return r.status_code
    return entregar


def _site() -> str:
    return os.environ.get("SARACURA_SITE_URL", "http://localhost:3000").rstrip("/")


def mensagem_cidadao(nome: str, uf: str, slug: str, nivel: str, antes: str | None) -> dict:
    rotulo = NIVEL.get(nivel, nivel)
    return {
        "title": f"{nome} ({uf}) em {rotulo}",
        "body": (f"Passou de {NIVEL.get(antes or 'normal', antes)} para {rotulo}. " if antes else "")
                + DICA.get(nivel, "Veja a situação agora."),
        "url": f"{_site()}/{slug}",
        "tag": f"mun-{slug}",
        "nivel": nivel,
    }


def mensagem_equipe(org: str, titulo: str, resumo: str | None, link: str, nivel: str, event_id: int) -> dict:
    return {
        "title": titulo,
        "body": " · ".join(x for x in (resumo, org) if x),
        "url": f"{_site()}{link}",
        "tag": f"evt-{event_id}",
        "nivel": nivel,
    }


def resumo_equipe(org: str, n: int) -> dict:
    return {
        "title": f"{n} avisos novos no painel",
        "body": f"{org}: veja no painel o que mudou nos seus municípios.",
        "url": f"{_site()}/painel",
        "tag": "painel-resumo",
        "nivel": "alerta",
    }


def _resultado(cur: psycopg.Cursor, tabela: str, chave: str, valor, status: int | None) -> bool:
    """Grava o resultado da entrega. Endereço que não existe mais (404/410) sai na hora; outra falha conta."""
    if status is not None and status < 300:
        cur.execute(f"update {tabela} set enviado_em = now(), falhas = 0 where {chave} = %s", (valor,))
        return True
    if status in (404, 410):
        cur.execute(f"delete from {tabela} where {chave} = %s", (valor,))
    else:
        cur.execute(f"update {tabela} set falhas = least(falhas + 1, 100) where {chave} = %s", (valor,))
    return False


def _tentar(entregar: Entregador, envio: Envio) -> int | None:
    try:
        return entregar(envio)
    except Exception as exc:  # rede ou serviço fora do ar: conta como falha, tenta no próximo aviso
        log.warning("push para %s falhou: %s", urlsplit(envio.endpoint).netloc, exc)
        return None


def enviar(conn: psycopg.Connection, entregar: Entregador | None = None) -> dict:
    """Uma rodada: avisos novos dos municípios seguidos por moradores e eventos dos painéis. Devolve as contagens."""
    with conn.cursor() as cur:
        cur.execute("select to_regprocedure('private.push_cidadao_pendentes()') is not null")
        if not cur.fetchone()[0]:  # migration 39 ainda não aplicada
            return {}
    client = None
    if entregar is None:
        cfg = config()
        if cfg is None:
            return {}
        client = httpx.Client(http2=False)
        entregar = _entregador(cfg, client)
    try:
        return {"cidadao": _cidadao(conn, entregar), "equipe": _equipe(conn, entregar)}
    finally:
        if client is not None:
            client.close()


def _cidadao(conn: psycopg.Connection, entregar: Entregador) -> int:
    with conn.cursor() as cur:
        cur.execute("select ibge_code, nome, uf, slug, nivel::text, antes::text from private.push_cidadao_pendentes()")
        municipios = cur.fetchall()
        conn.commit()  # o nível já foi marcado como avisado: uma queda no meio do envio não repete o aviso
        ok = 0
        for ibge, nome, uf, slug, nivel, antes in municipios:
            msg = mensagem_cidadao(nome, uf, slug, nivel, antes)
            cur.execute("select id, endpoint, p256dh, auth from push_cidadao where ibge_code = %s", (ibge,))
            for pid, endpoint, p256dh, auth in cur.fetchall():
                status = _tentar(entregar, Envio(endpoint, p256dh, auth, msg))
                ok += _resultado(cur, "push_cidadao", "id", pid, status)
            conn.commit()
            log.info("push: %s (%s) em %s", nome, uf, nivel)
        return ok


def _equipe(conn: psycopg.Connection, entregar: Entregador) -> int:
    with conn.cursor() as cur:
        cur.execute("select event_id, inscricao, endpoint, p256dh, auth, org_nome, tipo, nivel::text, titulo, resumo, link "
                    "from private.push_equipe_pendentes()")
        linhas = cur.fetchall()
        conn.commit()
        por_aparelho: dict[str, list[tuple]] = defaultdict(list)
        for linha in linhas:
            por_aparelho[str(linha[1])].append(linha)
        ok = 0
        for inscricao, eventos in por_aparelho.items():
            _, _, endpoint, p256dh, auth, org, *_ = eventos[0]
            if len(eventos) > MAX_POR_RODADA:
                msgs = [resumo_equipe(org, len(eventos))]
            else:
                msgs = [mensagem_equipe(org, titulo, resumo, link, nivel, eid)
                        for eid, _, _, _, _, _, _, nivel, titulo, resumo, link in eventos]
            status = None
            for msg in msgs:
                status = _tentar(entregar, Envio(endpoint, p256dh, auth, msg))
                if status is None or status >= 300:
                    break
            ok += _resultado(cur, "push_equipe", "id", inscricao, status)
        conn.commit()
        if ok:
            log.info("push: %s aparelhos da equipe avisados", ok)
        return ok


def enviar_teste(conn: psycopg.Connection, entregar: Entregador | None = None, minutos: int = 60) -> int:
    """Notificação de teste só para aparelhos inscritos nos últimos `minutos` (quem acabou de ativar para testar).

    Não toca no estado de deduplicação nem em quem se inscreveu antes: serve para conferir as chaves e a entrega.
    """
    client = None
    if entregar is None:
        cfg = config()
        if cfg is None:
            return 0
        client = httpx.Client()
        entregar = _entregador(cfg, client)
    msg = {"title": "Teste do Saracura", "body": "As notificações estão funcionando neste aparelho.",
           "url": f"{_site()}/", "tag": "teste", "nivel": "alerta"}
    ok = 0
    try:
        with conn.cursor() as cur:
            for tabela in ("push_cidadao", "push_equipe"):
                cur.execute(f"select id, endpoint, p256dh, auth from {tabela} "
                            "where criado_em > now() - make_interval(mins => %s)", (minutos,))
                for pid, endpoint, p256dh, auth in cur.fetchall():
                    status = _tentar(entregar, Envio(endpoint, p256dh, auth, msg))
                    log.info("teste para %s: %s", urlsplit(endpoint).netloc, status)
                    ok += status is not None and status < 300
        return ok
    finally:
        if client is not None:
            client.close()
