"""Cliente HTTP único: timeout, retry com backoff exponencial e hash da resposta."""

from __future__ import annotations

import hashlib
import time
from dataclasses import dataclass

import httpx

USER_AGENT = "Saracura/0.1 (+https://saracura.app; monitoramento de risco)"
RETRY_STATUS = {429, 500, 502, 503, 504}


@dataclass(frozen=True)
class RawResponse:
    url: str
    status: int
    body: bytes
    latency_ms: int

    @property
    def sha256(self) -> str:
        return hashlib.sha256(self.body).hexdigest()


class FetchError(RuntimeError):
    def __init__(self, url: str, message: str, status: int | None = None):
        super().__init__(f"{url}: {message}")
        self.url = url
        self.status = status


def fetch(url: str, *, headers: dict[str, str] | None = None, timeout: float = 30,
          retries: int = 3, backoff: float = 2.0, client: httpx.Client | None = None) -> RawResponse:
    own = client is None
    client = client or httpx.Client(follow_redirects=True)
    try:
        last_error: FetchError | None = None
        for attempt in range(retries + 1):
            started = time.monotonic()
            try:
                resp = client.get(url, headers={"User-Agent": USER_AGENT, **(headers or {})}, timeout=timeout)
            except httpx.HTTPError as exc:
                last_error = FetchError(url, f"{type(exc).__name__}: {exc}")
            else:
                latency = int((time.monotonic() - started) * 1000)
                if resp.status_code < 400:
                    return RawResponse(url, resp.status_code, resp.content, latency)
                last_error = FetchError(url, f"HTTP {resp.status_code}", resp.status_code)
                if resp.status_code not in RETRY_STATUS:
                    break
            if attempt < retries:
                time.sleep(backoff * (2 ** attempt))
        assert last_error is not None
        raise last_error
    finally:
        if own:
            client.close()
