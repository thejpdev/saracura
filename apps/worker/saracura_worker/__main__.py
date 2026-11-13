"""Linha de comando do worker.

  saracura-worker run-due                 coleta as fontes vencidas e recalcula o estado (uma vez)
  saracura-worker run --source <slug>     coleta uma fonte agora e recalcula o estado
  saracura-worker refresh                 só recalcula o estado atual (chuva por setor, níveis, histórico)
  saracura-worker preview --source <slug> busca e interpreta, mostra amostra, NÃO grava
  saracura-worker loop                    ciclo + cargas a cada 30 s (processo contínuo); grava a batida em /status
  saracura-worker ciclo                   uma volta de tempo real e a batida (Cloud Run Job a cada 5 min)
  saracura-worker cargas                  arquivos grandes que venceram: ECMWF, locais, Atlas (Cloud Run Job a cada hora)
  saracura-worker sync-catalog [--force]  cria no banco as fontes do catálogo versionado
  saracura-worker notify                  envia os e-mails de alerta pendentes (o loop já faz isso)
  saracura-worker push                    envia agora as notificações no celular e no computador (o ciclo já faz isso)
  saracura-worker push-teste              notificação de teste para quem ativou na última hora (conferir as chaves)
  saracura-worker resumo-ia               escreve agora os resumos por IA que faltam nas ocorrências abertas
  saracura-worker ana-estacoes            cadastra o inventário da ANA e coleta as dos municípios dos clientes
  saracura-worker desastres               recarrega agora o histórico de desastres (Atlas Digital, MIDR)
  saracura-worker el-nino                 baixa agora o índice ONI de El Niño e La Niña (NOAA)

Lê a conexão de DATABASE_URL (do ambiente ou do .env da raiz). E-mail: RESEND_API_KEY e SARACURA_EMAIL_FROM.
Resumo das ocorrências por IA: CLOUDFLARE_AI_ACCOUNT_ID e CLOUDFLARE_AI_TOKEN, ou GEMINI_API_KEY
(e, se quiser, SARACURA_IA_MODELO). Notificações no aparelho (push): VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import time
from dataclasses import asdict
from datetime import UTC, datetime

import psycopg

from . import ana, catalog, chuva_prevista, desastres, enso, locais, notify, previsao, push, resumo_ia, sink
from .models import Observation
from .runner import collect, load_sources, run_due, run_source


def _connect() -> psycopg.Connection:
    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("defina DATABASE_URL")
    return psycopg.connect(url)


def _load_env_file() -> None:
    """Lê o .env da raiz do repositório (para o `npm run dev`); o que já está no ambiente vale mais."""
    path = os.path.join(os.path.dirname(__file__), "..", "..", "..", ".env")
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                name, sep, value = line.strip().partition("=")
                name = name.strip()
                if sep and name and not name.startswith("#"):
                    os.environ.setdefault(name, value.strip().strip("'\""))
    except OSError:
        pass


def _preview(slug: str, limit: int) -> None:
    with _connect() as conn:
        sources = load_sources(conn, slug=slug)
    if not sources:
        sys.exit(f"fonte {slug!r} não encontrada")
    result, responses, errors = collect(sources[0], datetime.now(UTC))
    sample = []
    for rec in result.records[:limit]:
        d = asdict(rec)
        if isinstance(rec, Observation):
            d = {"estacao": rec.station.codigo, "variavel": rec.variavel, "ts": rec.ts, "valor": rec.valor}
        d.pop("geometry", None)
        d.pop("raw", None)
        sample.append(d)
    print(json.dumps({
        "respostas": [{"url": r.url, "status": r.status, "ms": r.latency_ms, "bytes": len(r.body)} for r in responses],
        "registros": len(result.records),
        "rejeitados": len(result.rejected),
        "mais_recente": result.newest_ts(),
        "amostra": sample,
        "amostra_rejeitados": [asdict(r) for r in result.rejected[:limit]],
        "erros": errors,
    }, ensure_ascii=False, indent=2, default=str))


def _coleta(conn: psycopg.Connection) -> None:
    """A parte de tempo real de uma volta: fontes vencidas, previsão do INMET e e-mails de alerta."""
    run_due(conn, cargas=False)
    try:
        previsao.coletar(conn)
    except Exception:  # a previsão nunca para a coleta de chuva
        previsao.log.exception("previsão do INMET falhou")
        conn.rollback()
    notify.send_pending(conn)
    try:
        push.enviar(conn)
    except Exception:  # a notificação no aparelho nunca para a coleta nem os e-mails
        push.log.exception("notificações push falharam")
        conn.rollback()
    try:
        resumo_ia.gerar_pendentes(conn)
    except Exception:  # o resumo por IA nunca para a coleta nem os e-mails
        resumo_ia.log.exception("resumo das ocorrências falhou")
        conn.rollback()


def _cargas(conn: psycopg.Connection) -> None:
    """Os arquivos grandes, que cada módulo só baixa quando venceu: setores do SGB, ECMWF, escolas e saúde, Atlas, ONI."""
    try:
        run_due(conn, cargas=True)
    except Exception:  # uma carga com erro nunca para as outras nem a coleta de chuva
        logging.exception("fontes de carga falharam")
        conn.rollback()
    for modulo, nome in ((chuva_prevista, "chuva prevista do ECMWF"), (locais, "carga de locais"),
                         (desastres, "carga do Atlas de desastres"), (enso, "índice ONI da NOAA")):
        try:
            modulo.coletar(conn)
        except Exception:  # uma carga com erro nunca para as outras nem a coleta de chuva
            modulo.log.exception("%s falhou", nome)
            conn.rollback()
    try:
        sink.retencao(conn)
    except psycopg.Error:  # a retenção nunca para as cargas; tenta de novo na próxima hora
        logging.exception("retenção falhou")
        conn.rollback()


def _batida(conn: psycopg.Connection, iniciado_em: datetime, ciclos: int) -> None:
    try:
        sink.heartbeat(conn, iniciado_em=iniciado_em, ciclos=ciclos)
    except psycopg.Error:  # banco sem a migration 31: a coleta continua sem a batida
        logging.warning("batida do worker não gravada (migration 31 aplicada?)")
        conn.rollback()


def main() -> None:
    parser = argparse.ArgumentParser(prog="saracura-worker")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("run-due")
    sub.add_parser("loop")
    sub.add_parser("ciclo", help="uma volta da coleta de tempo real e a batida (para rodar agendado)")
    sub.add_parser("cargas", help="baixa os arquivos grandes que venceram: ECMWF, escolas e saúde, Atlas")
    sub.add_parser("refresh")
    sub.add_parser("notify")
    sub.add_parser("resumo-ia")
    sub.add_parser("push", help="envia agora as notificações push pendentes")
    sub.add_parser("push-teste", help="notificação de teste para os aparelhos que ativaram na última hora")
    p_run = sub.add_parser("run")
    p_run.add_argument("--source", required=True)
    p_prev = sub.add_parser("preview")
    p_prev.add_argument("--source", required=True)
    p_prev.add_argument("--limit", type=int, default=5)
    sub.add_parser("ana-estacoes", help="cadastra o inventário da ANA e escolhe as estações a coletar")
    sub.add_parser("previsao", help="busca agora a previsão do INMET dos municípios dos clientes")
    sub.add_parser("chuva-prevista", help="baixa agora a chuva prevista (mm) do ECMWF para os municípios dos clientes")
    sub.add_parser("locais", help="carrega agora escolas (IBGE) e unidades de saúde (CNES) dos municípios dos clientes")
    sub.add_parser("desastres", help="recarrega agora o histórico de desastres do Atlas Digital (MIDR)")
    sub.add_parser("el-nino", help="baixa agora o índice ONI de El Niño e La Niña (NOAA)")
    p_sync = sub.add_parser("sync-catalog")
    p_sync.add_argument("--force", action="store_true", help="sobrescreve edições feitas pela tela de admin")
    args = parser.parse_args()
    _load_env_file()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

    if args.cmd == "preview":
        _preview(args.source, args.limit)
    elif args.cmd == "run":
        with _connect() as conn:
            sources = load_sources(conn, slug=args.source)
            if not sources:
                sys.exit(f"fonte {args.source!r} não encontrada")
            report = run_source(conn, sources[0])
            if report.status == "ok":
                # Sem isso a página não mostra a chuva coletada até a próxima rodada do loop.
                sink.refresh_state(conn)
                conn.commit()
            print(json.dumps(asdict(report), ensure_ascii=False, indent=2))
    elif args.cmd == "refresh":
        with _connect() as conn:
            sink.refresh_state(conn)
            conn.commit()
            print("estado atual recalculado")
    elif args.cmd == "notify":
        with _connect() as conn:
            print("e-mails enviados:", notify.send_pending(conn))
    elif args.cmd == "push":
        with _connect() as conn:
            if push.config() is None:
                print("sem VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY: as notificações push estão desligadas")
            print(json.dumps(push.enviar(conn), ensure_ascii=False))
    elif args.cmd == "push-teste":
        with _connect() as conn:
            if push.config() is None:
                sys.exit("defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY no .env (npm run vapid)")
            print("notificações de teste entregues:", push.enviar_teste(conn))
    elif args.cmd == "resumo-ia":
        with _connect() as conn:
            if not resumo_ia.configurado():
                print("sem CLOUDFLARE_AI_ACCOUNT_ID/CLOUDFLARE_AI_TOKEN nem GEMINI_API_KEY: o resumo por IA está desligado")
            print("resumos gerados:", resumo_ia.gerar_pendentes(conn, limit=20))
    elif args.cmd == "ana-estacoes":
        with _connect() as conn:
            print(json.dumps(ana.sync_estacoes(conn), ensure_ascii=False))
    elif args.cmd == "previsao":
        with _connect() as conn:
            print(json.dumps(previsao.coletar(conn, forcar=True), ensure_ascii=False))
    elif args.cmd == "chuva-prevista":
        with _connect() as conn:
            print(json.dumps(chuva_prevista.coletar(conn, forcar=True), ensure_ascii=False))
    elif args.cmd == "locais":
        with _connect() as conn:
            print(json.dumps(locais.coletar(conn, forcar=True), ensure_ascii=False))
    elif args.cmd == "desastres":
        with _connect() as conn:
            print(json.dumps(desastres.coletar(conn, forcar=True), ensure_ascii=False))
    elif args.cmd == "el-nino":
        with _connect() as conn:
            print(json.dumps(enso.coletar(conn, forcar=True), ensure_ascii=False))
    elif args.cmd == "sync-catalog":
        with _connect() as conn:
            print("fontes criadas/atualizadas:", catalog.sync(conn, force=args.force) or "nenhuma")
    elif args.cmd == "run-due":
        with _connect() as conn:
            for r in run_due(conn):
                print(json.dumps(asdict(r), ensure_ascii=False))
    elif args.cmd == "ciclo":
        with _connect() as conn:
            _coleta(conn)
            _batida(conn, datetime.now(UTC), 1)
    elif args.cmd == "cargas":
        with _connect() as conn:
            _cargas(conn)
    elif args.cmd == "loop":
        iniciado_em, ciclos = datetime.now(UTC), 0
        while True:
            try:
                with _connect() as conn:
                    _coleta(conn)
                    _cargas(conn)
                    ciclos += 1
                    _batida(conn, iniciado_em, ciclos)
            except psycopg.Error:
                logging.exception("falha de banco; nova tentativa em 30 s")
            time.sleep(30)

if __name__ == "__main__":
    main()
