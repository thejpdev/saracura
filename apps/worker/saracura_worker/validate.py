"""Controle de qualidade antes de gravar: nada de dado do futuro, velho demais ou fisicamente impossível."""

from __future__ import annotations

from datetime import datetime, timedelta

from .models import Observation, ParseResult, Rejected

FUTURE_TOLERANCE = timedelta(minutes=15)

# Limites físicos generosos: acima disso é erro de sensor ou de leitura, não chuva
MAX_VALUE = {
    "chuva_mm": 150.0,
    "chuva_acum_1h": 250.0,
    "chuva_acum_3h": 400.0,
    "chuva_acum_6h": 500.0,
    "chuva_acum_12h": 650.0,
    "chuva_acum_24h": 800.0,
    "chuva_acum_48h": 1000.0,
    "chuva_acum_72h": 1200.0,
    "chuva_acum_96h": 1400.0,
}


def validate(result: ParseResult, now: datetime, *, max_age: timedelta) -> ParseResult:
    out = ParseResult(rejected=list(result.rejected))
    # leitura sem valor só conta se a hora dela passa nas mesmas regras de data
    out.readings = [r for r in result.readings if now - max_age <= r.ts <= now + FUTURE_TOLERANCE]
    for rec in result.records:
        if isinstance(rec, Observation):
            reason = _check_observation(rec, now, max_age)
            if reason:
                out.rejected.append(Rejected(reason, f"{rec.station.provedor}:{rec.station.codigo} "
                                                     f"{rec.variavel}={rec.valor} @ {rec.ts.isoformat()}"))
                continue
        out.records.append(rec)
    return out


def _check_observation(rec: Observation, now: datetime, max_age: timedelta) -> str | None:
    if rec.ts > now + FUTURE_TOLERANCE:
        return "data no futuro (fuso horário da fonte errado?)"
    if rec.ts < now - max_age:
        return "dado antigo demais (estação parada?)"
    if rec.variavel.startswith("chuva") and rec.valor < 0:
        return "chuva negativa"
    limit = MAX_VALUE.get(rec.variavel)
    if limit is not None and rec.valor > limit:
        return f"valor acima do limite físico ({limit})"
    return None
