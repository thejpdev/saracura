from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest

from saracura_worker import catalog
from saracura_worker.http import RawResponse
from saracura_worker.sources import Source

FIXTURES = Path(__file__).parent / "fixtures"
NOW = datetime(2026, 10, 27, 15, 0, tzinfo=UTC)


def fixture_bytes(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def catalog_source(slug: str, **overrides) -> Source:
    row = next(s for s in catalog.load() if s["slug"] == slug)
    return Source.from_row({"id": f"id-{slug}", **row, **overrides})


@pytest.fixture
def now() -> datetime:
    return NOW


class FakeFetcher:
    """Responde por trecho de URL; registra as URLs pedidas."""

    def __init__(self, routes: dict[str, bytes | Exception]):
        self.routes = routes
        self.calls: list[str] = []

    def __call__(self, url: str, **_kwargs) -> RawResponse:
        self.calls.append(url)
        for fragment, body in self.routes.items():
            if fragment in url:
                if isinstance(body, Exception):
                    raise body
                return RawResponse(url, 200, body, 12)
        from saracura_worker.http import FetchError
        raise FetchError(url, "HTTP 404", 404)
