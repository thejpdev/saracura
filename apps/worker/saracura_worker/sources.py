"""Configuração de fonte (linha de data_sources) e montagem das requisições.

Placeholders aceitos em `endpoint`:
  {<nome>}          um valor de params.iterate[<nome>] (gera uma requisição por valor)
  {window_start}    início da janela (agora - params.window_hours), formatado com params.date_format
  {window_end}      agora, no mesmo formato
  {start_index}     paginação (quando params.page_size existe)
  {page_size}
"""

from __future__ import annotations

import itertools
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo


class SourceConfigError(ValueError):
    pass


@dataclass(frozen=True)
class Request:
    url: str
    headers: dict[str, str] = field(default_factory=dict)
    page_start: int | None = None


@dataclass(frozen=True)
class Source:
    id: str
    slug: str
    provedor: str
    kind: str
    target: str
    endpoint: str
    mapping: dict[str, Any]
    params: dict[str, Any] = field(default_factory=dict)
    auth: dict[str, Any] = field(default_factory=lambda: {"type": "none"})
    interval_seconds: int = 600
    timeout_seconds: int = 30
    fallback_of: str | None = None
    enabled: bool = True

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> Source:
        keys = cls.__dataclass_fields__.keys()
        return cls(**{k: (str(v) if k in ("id", "fallback_of") and v is not None else v)
                      for k, v in row.items() if k in keys})

    @property
    def page_size(self) -> int | None:
        return self.params.get("page_size")


def auth_material(source: Source, env: dict[str, str] | None = None) -> tuple[dict[str, str], dict[str, str]]:
    """Devolve (headers, query) de autenticação. O segredo vem de variável de ambiente, nunca do banco."""
    env = os.environ if env is None else env
    kind = source.auth.get("type", "none")
    if kind == "none":
        return {}, {}
    ref = source.auth.get("secret_ref")
    if not ref or ref not in env:
        raise SourceConfigError(f"{source.slug}: variável de ambiente {ref!r} não definida")
    secret = env[ref]
    if kind == "bearer":
        return {"Authorization": f"Bearer {secret}"}, {}
    if kind == "query_token":
        return {}, {source.auth.get("param", "token"): secret}
    if kind == "basic":
        import base64
        user = source.auth.get("user", "")
        return {"Authorization": "Basic " + base64.b64encode(f"{user}:{secret}".encode()).decode()}, {}
    raise SourceConfigError(f"{source.slug}: tipo de autenticação desconhecido {kind!r}")


def build_requests(source: Source, now: datetime, *, start_index: int = 0,
                   env: dict[str, str] | None = None) -> list[Request]:
    headers, query = auth_material(source, env)
    tz = ZoneInfo(source.params.get("tz", "UTC"))
    fmt = source.params.get("date_format", "%Y-%m-%dT%H:%M:%S")
    local_now = now.astimezone(tz)
    base_vars: dict[str, Any] = {
        "window_end": local_now.strftime(fmt),
        "window_start": (local_now - timedelta(hours=source.params.get("window_hours", 24))).strftime(fmt),
    }
    if source.page_size:
        base_vars |= {"start_index": start_index, "page_size": source.page_size}

    iterate: dict[str, list[Any]] = source.params.get("iterate", {})
    names = list(iterate)
    combos = itertools.product(*(iterate[n] for n in names)) if names else [()]
    out = []
    for combo in combos:
        vars_ = base_vars | dict(zip(names, combo, strict=True))
        try:
            url = source.endpoint.format(**vars_)
        except KeyError as exc:
            raise SourceConfigError(f"{source.slug}: placeholder sem valor: {exc}") from exc
        if query:
            sep = "&" if "?" in url else "?"
            url += sep + "&".join(f"{k}={v}" for k, v in query.items())
        out.append(Request(url=url, headers=headers, page_start=start_index if source.page_size else None))
    return out
