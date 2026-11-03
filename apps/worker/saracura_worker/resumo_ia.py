"""Resumo da situação escrito por IA para cada ocorrência aberta (tabela incident_summaries, migration 34).

Quando uma ocorrência abre ou muda de nível, o banco já tem tudo o que o painel mostra: setores em nível, pessoas,
chuva, aviso oficial, escolas, unidades de saúde e abrigos, e os itens pendentes do plano de contingência
(private.incident_ai_context). O worker manda esses dados para um modelo de linguagem e grava a resposta: um resumo
de até 3 frases e até 5 próximos passos, tirados do plano. Um resumo por ocorrência e nível.

Dois provedores, escolhidos pelas variáveis de ambiente (sem nenhuma, nada é gerado e o resto do worker segue igual):
- Cloudflare Workers AI (CLOUDFLARE_AI_ACCOUNT_ID e CLOUDFLARE_AI_TOKEN): plano gratuito com cota diária e modelos de
  pesos abertos; o padrão é o Llama 3.3 70B, da Meta. Tem preferência quando as duas configurações existem.
- API Gemini do Google (GEMINI_API_KEY): o padrão é o Gemini Flash-Lite; "gemma-4-31b-it" usa o Gemma, de pesos
  abertos, na mesma chave.
SARACURA_IA_MODELO troca o modelo do provedor em uso.

O texto da IA é apoio para a equipe, nunca alerta oficial: o painel diz isso junto do resumo.
O botão "Gerar resumo agora" do painel faz o mesmo pedido em apps/web/src/lib/resumo-ia.ts: mudou as instruções ou
o provedor aqui, mude lá também.
"""

from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Callable

import httpx
import psycopg

log = logging.getLogger("saracura.resumo_ia")

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent"
MODELO_PADRAO = "gemini-flash-lite-latest"
CLOUDFLARE_URL = "https://api.cloudflare.com/client/v4/accounts/{conta}/ai/run/{modelo}"
MODELO_CLOUDFLARE = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
MAX_TENTATIVAS = 3
POR_RODADA = 3  # cada chamada leva alguns segundos: não atrasa a coleta de chuva
MAX_RESUMO = 600
MAX_PASSO = 220
MAX_PASSOS = 5

# Recebe o prompt, devolve o texto do modelo. Nos testes, uma função falsa.
Modelo = Callable[[str], str]

NIVEL = {"normal": "normal", "atencao": "atenção", "alerta": "alerta", "alerta_maximo": "alerta máximo"}

INSTRUCOES = """Você apoia a Defesa Civil de um município brasileiro durante uma ocorrência de chuva.
Abaixo estão os dados da situação agora, em JSON, tirados do painel do Saracura (chuva medida por pluviômetros do
Cemaden e da ANA, avisos do INMET e setores de risco do Serviço Geológico do Brasil).

Escreva em português do Brasil, em tom direto e profissional, para a equipe de plantão:
1. RESUMO: no máximo 3 frases dizendo o que está acontecendo, onde e quantas pessoas estão nos setores em nível.
   Cite a chuva e o aviso oficial só se estiverem nos dados.
2. PASSOS: de 2 a 5 próximos passos, em ordem de prioridade. Use os itens pendentes do plano de contingência
   (plano_pendente), com as palavras do plano. Se houver escolas, unidades de saúde ou abrigos em risco, cite pelo nome
   o que for mais urgente. Se o plano estiver vazio, sugira passos gerais e curtos de Defesa Civil.

Regras: use só os dados abaixo; não invente números, nomes, ruas nem previsão; não diga que é alerta oficial;
não use markdown, emoji nem negrito.

Responda exatamente neste formato:
RESUMO: <texto>
PASSOS:
- <passo>
- <passo>
"""


def _gemini(prompt: str) -> str:
    r = httpx.post(
        GEMINI_URL.format(modelo=_nome_modelo()),
        headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"]},
        json={"contents": [{"role": "user", "parts": [{"text": prompt}]}],
              "generationConfig": {"temperature": 0.2, "maxOutputTokens": 600}},
        timeout=40,
    )
    if r.status_code >= 300:
        raise RuntimeError(f"Gemini {r.status_code}: {r.text[:300]}")
    partes = (r.json().get("candidates") or [{}])[0].get("content", {}).get("parts") or []
    texto = "".join(p.get("text", "") for p in partes).strip()
    if not texto:
        raise RuntimeError("Gemini respondeu sem texto")
    return texto


def _cloudflare(prompt: str) -> str:
    r = httpx.post(
        CLOUDFLARE_URL.format(conta=os.environ["CLOUDFLARE_AI_ACCOUNT_ID"], modelo=_nome_modelo()),
        headers={"Authorization": f"Bearer {os.environ['CLOUDFLARE_AI_TOKEN']}"},
        json={"messages": [{"role": "user", "content": prompt}], "temperature": 0.2, "max_tokens": 600},
        timeout=40,
    )
    if r.status_code >= 300:
        raise RuntimeError(f"Cloudflare {r.status_code}: {r.text[:300]}")
    texto = str((r.json().get("result") or {}).get("response") or "").strip()
    if not texto:
        raise RuntimeError("Cloudflare respondeu sem texto")
    return texto


def _usa_cloudflare() -> bool:
    return bool(os.environ.get("CLOUDFLARE_AI_ACCOUNT_ID") and os.environ.get("CLOUDFLARE_AI_TOKEN"))


def _nome_modelo() -> str:
    return os.environ.get("SARACURA_IA_MODELO") or (MODELO_CLOUDFLARE if _usa_cloudflare() else MODELO_PADRAO)


def configurado() -> bool:
    return _usa_cloudflare() or bool(os.environ.get("GEMINI_API_KEY"))


def montar_prompt(contexto: dict) -> str:
    return INSTRUCOES + "\nDADOS:\n" + json.dumps(contexto, ensure_ascii=False, default=str)


def _limpa(s: str) -> str:
    s = re.sub(r"[*_`#]+", "", s)  # o modelo às vezes manda markdown mesmo pedindo que não
    return re.sub(r"\s+", " ", s).strip()


def interpretar(texto: str) -> tuple[str, list[str]]:
    """Separa RESUMO e PASSOS da resposta. Erro se não houver resumo."""
    m = re.search(r"RESUMO\s*:\s*(.*?)(?:\n\s*PASSOS\s*:|\Z)", texto, flags=re.DOTALL | re.IGNORECASE)
    resumo = _limpa(m.group(1)) if m else ""
    if not resumo:
        raise ValueError(f"resposta sem RESUMO: {texto[:200]!r}")
    if len(resumo) > MAX_RESUMO:
        resumo = resumo[: MAX_RESUMO - 1].rsplit(" ", 1)[0] + "…"
    passos: list[str] = []
    p = re.search(r"PASSOS\s*:(.*)", texto, flags=re.DOTALL | re.IGNORECASE)
    if p:
        for linha in p.group(1).splitlines():
            linha = re.sub(r"^\s*(?:[-•*]|\d+[.)])\s*", "", linha)
            linha = _limpa(linha)
            if linha:
                passos.append(linha if len(linha) <= MAX_PASSO else linha[: MAX_PASSO - 1].rsplit(" ", 1)[0] + "…")
    return resumo, passos[:MAX_PASSOS]


def _pendentes(cur: psycopg.Cursor, limit: int) -> list[tuple]:
    """Ocorrências abertas sem resumo do nível atual (ou com falha que ainda pode tentar de novo)."""
    cur.execute(
        "select i.id, i.org_id, i.nivel from incidents i "
        "left join incident_summaries s on s.incident_id = i.id and s.nivel = i.nivel "
        "where i.status <> 'encerrada' and i.nivel <> 'normal' "
        "  and (s.id is null or (s.status = 'falhou' and s.tentativas < %s "
        "                        and s.gerado_em < now() - interval '10 minutes')) "
        "order by i.nivel desc, i.updated_at desc limit %s",
        (MAX_TENTATIVAS, limit),
    )
    return cur.fetchall()


def gerar_pendentes(conn: psycopg.Connection, modelo: Modelo | None = None, limit: int = POR_RODADA) -> int:
    """Gera os resumos que faltam. Devolve quantos foram gravados com sucesso."""
    with conn.cursor() as cur:
        cur.execute("select to_regclass('public.incident_summaries') is not null")
        if not cur.fetchone()[0]:  # banco sem a migration 34
            return 0
        if modelo is None:
            if not configurado():
                return 0  # função desligada: não é erro
            modelo = _cloudflare if _usa_cloudflare() else _gemini
        nome_modelo = _nome_modelo()

        feitos = 0
        for inc_id, org_id, nivel in _pendentes(cur, limit):
            cur.execute("select private.incident_ai_context(%s)", (inc_id,))
            contexto = cur.fetchone()[0] or {}
            try:
                resumo, passos = interpretar(modelo(montar_prompt(contexto)))
            except Exception as exc:  # rede, limite da API ou resposta fora do formato: tenta de novo depois
                log.warning("resumo da ocorrência %s falhou: %s", inc_id, exc)
                cur.execute(
                    "insert into incident_summaries (incident_id, org_id, nivel, status, modelo, contexto, erro) "
                    "values (%s, %s, %s, 'falhou', %s, %s, %s) "
                    "on conflict (incident_id, nivel) do update set status = 'falhou', erro = excluded.erro, "
                    "  contexto = excluded.contexto, modelo = excluded.modelo, gerado_em = now(), "
                    "  tentativas = incident_summaries.tentativas + 1",
                    (inc_id, org_id, nivel, nome_modelo, json.dumps(contexto, default=str), str(exc)[:500]),
                )
                conn.commit()
                continue
            cur.execute(
                "insert into incident_summaries (incident_id, org_id, nivel, status, resumo, passos, modelo, contexto) "
                "values (%s, %s, %s, 'ok', %s, %s, %s, %s) "
                "on conflict (incident_id, nivel) do update set status = 'ok', resumo = excluded.resumo, "
                "  passos = excluded.passos, modelo = excluded.modelo, contexto = excluded.contexto, erro = null, "
                "  gerado_em = now(), tentativas = incident_summaries.tentativas + 1",
                (inc_id, org_id, nivel, resumo, passos, nome_modelo, json.dumps(contexto, default=str)),
            )
            cur.execute(
                "insert into incident_events (incident_id, tipo, descricao, dados) values (%s, 'resumo_ia', %s, %s)",
                (inc_id, f"Resumo da situação em {NIVEL.get(nivel, nivel)} (IA): {resumo}",
                 json.dumps({"nivel": nivel, "modelo": nome_modelo, "passos": passos}, ensure_ascii=False)),
            )
            conn.commit()
            feitos += 1
        if feitos:
            log.info("%s resumos de ocorrência gerados", feitos)
        return feitos
