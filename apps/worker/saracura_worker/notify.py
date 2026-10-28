"""Envio dos e-mails de alerta que o banco põe na fila (tabela notifications, migration 16).

Usa a API do Resend (RESEND_API_KEY, SARACURA_EMAIL_FROM). Os links do e-mail usam SARACURA_SITE_URL.
E-mail que não sai em 2 horas é descartado: aviso de chuva velho atrapalha mais do que ajuda.
"""

from __future__ import annotations

import html
import logging
import os
from collections.abc import Callable

import httpx
import psycopg

log = logging.getLogger("saracura.notify")

RESEND_URL = "https://api.resend.com/emails"
MAX_TENTATIVAS = 3

Sender = Callable[[dict], None]


def _resend(payload: dict) -> None:
    r = httpx.post(RESEND_URL, json=payload, timeout=20,
                   headers={"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}"})
    if r.status_code >= 300:
        raise RuntimeError(f"Resend {r.status_code}: {r.text[:300]}")


def build_email(assunto: str, corpo: str, link: str | None, destino: str) -> dict:
    site = os.environ.get("SARACURA_SITE_URL", "http://localhost:3000").rstrip("/")
    url = f"{site}{link}" if link and link.startswith("/") else (link or site)
    texto = f"{corpo}\n\nAbrir no Saracura: {url}\n\nVocê recebe este e-mail porque está na lista de contatos do painel."
    paragrafos = "".join(f"<p>{html.escape(p)}</p>" for p in corpo.split("\n") if p.strip())
    corpo_html = (
        f'<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#15191e">'
        f"{paragrafos}"
        f'<p><a href="{html.escape(url)}" style="display:inline-block;padding:10px 16px;background:#0f766e;'
        f'color:#fff;border-radius:6px;text-decoration:none;font-weight:600">Abrir no Saracura</a></p>'
        f'<p style="color:#5b6670;font-size:13px">Você recebe este e-mail porque está na lista de contatos '
        f"do painel do Saracura.</p></div>"
    )
    return {
        "from": os.environ.get("SARACURA_EMAIL_FROM", "Saracura <nao-responda@saracura.zetabyte.company>"),
        "to": [destino],
        "subject": assunto,
        "text": texto,
        "html": corpo_html,
    }


TIPO_LOCAL = {"abrigo": "Abrigo", "saude": "Saúde", "escola": "Escola", "ponte": "Ponte",
              "ativo_empresa": "Ativo", "outro": "Local"}
NIVEL = {"atencao": "atenção", "alerta": "alerta", "alerta_maximo": "alerta máximo"}
MAX_LOCAIS = 12


def _raio(x: dict) -> int:
    """Distância em que o local conta para o setor (migration 25): 500 m para ativo de empresa."""
    return 500 if x.get("tipo") == "ativo_empresa" else 100


def locais_texto(locais: list[dict] | None) -> str:
    """Escolas, unidades de saúde e abrigos nos setores em atenção ou acima, para o fim do e-mail."""
    if not locais:
        return ""
    linhas = [
        f"· {TIPO_LOCAL.get(x['tipo'], 'Local')}: {x['nome']}"
        + (f" ({x['subtipo']})" if x.get("subtipo") else "")
        + f", {'dentro do setor' if x.get('dentro') else f'a menos de {_raio(x)} m do setor'} em {NIVEL.get(x['nivel'], x['nivel'])}"
        for x in locais[:MAX_LOCAIS]
    ]
    if len(locais) > MAX_LOCAIS:
        linhas.append(f"· e mais {len(locais) - MAX_LOCAIS} locais (veja no painel)")
    return "\n\nLocais nos setores em atenção ou acima:\n" + "\n".join(linhas)


def send_pending(conn: psycopg.Connection, sender: Sender | None = None, limit: int = 50) -> int:
    """Envia os e-mails pendentes. Devolve quantos saíram."""
    with conn.cursor() as cur:
        # Antes da migration 16 a fila de e-mail não existe: não há o que enviar.
        cur.execute("select to_regprocedure('evaluate_org_levels(uuid)') is not null")
        if not cur.fetchone()[0]:
            return 0
        cur.execute(
            "update notifications set status = 'falhou', erro = 'expirou sem envio' "
            "where status = 'pendente' and criado_em < now() - interval '2 hours'"
        )
        # Na subida de nível, o e-mail lista os locais em risco (migration 21)
        cur.execute("select to_regprocedure('private.places_at_risk(uuid,char)') is not null")
        com_locais = cur.fetchone()[0]
        cur.execute(
            "select n.id, n.destino, n.assunto, n.corpo, n.link, "
            "       case when %s and n.template = 'nivel_subiu' and e.ibge_code is not null "
            "            then private.places_at_risk(n.org_id, e.ibge_code) end "
            "from notifications n left join org_events e on e.id = n.event_id "
            "where n.status = 'pendente' and n.canal = 'email' order by n.criado_em limit %s for update of n skip locked",
            (com_locais, limit),
        )
        rows = cur.fetchall()
        if not rows:
            conn.commit()
            return 0

        if sender is None:
            if not os.environ.get("RESEND_API_KEY"):
                cur.execute(
                    "update notifications set status = 'falhou', erro = 'e-mail não configurado (RESEND_API_KEY)' "
                    "where id = any(%s)",
                    ([r[0] for r in rows],),
                )
                conn.commit()
                log.warning("%s e-mails descartados: falta RESEND_API_KEY no .env", len(rows))
                return 0
            sender = _resend

        sent = 0
        for nid, destino, assunto, corpo, link, locais in rows:
            try:
                sender(build_email(assunto or "Saracura", (corpo or "") + locais_texto(locais), link, destino))
            except Exception as exc:  # erro de rede ou do Resend: tenta de novo na próxima rodada
                log.warning("e-mail para %s falhou: %s", destino, exc)
                cur.execute(
                    "update notifications set tentativas = tentativas + 1, erro = %s, "
                    "status = case when tentativas + 1 >= %s then 'falhou' else 'pendente' end where id = %s",
                    (str(exc)[:500], MAX_TENTATIVAS, nid),
                )
                continue
            cur.execute("update notifications set status = 'enviado', enviado_em = now(), erro = null where id = %s",
                        (nid,))
            sent += 1
        conn.commit()
        if sent:
            log.info("%s e-mails de alerta enviados", sent)
        return sent
