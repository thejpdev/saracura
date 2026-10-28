"""Transforma registros já decodificados (dicts) em tipos do domínio, conforme o `target` da fonte.

Os conectores só decodificam o formato (JSON, XML, GeoJSON) em uma lista de dicts.
Estas funções fazem o resto, então qualquer formato novo reaproveita tudo daqui.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

from .mapping import (
    DEFAULT_NULL_TOKENS,
    MappingError,
    field_text,
    get_path,
    parse_date,
    parse_ts,
    to_float,
    to_int,
)
from .models import ExternalAlert, Observation, ParseResult, Reading, Rejected, RiskAreaRecord, StationRef

GRADE_ORDER = ["baixo", "medio", "alto", "muito_alto"]
LEVEL_ORDER = ["normal", "atencao", "alerta", "alerta_maximo"]


def _snippet(record: Any) -> str:
    try:
        return json.dumps(record, ensure_ascii=False, default=str)[:300]
    except TypeError:
        return str(record)[:300]


def _station(record: dict, spec: dict, provedor: str) -> StationRef:
    codigo = field_text(record, spec["codigo"])
    if not codigo:
        raise MappingError("estação sem código")
    lat = to_float(get_path(record, spec["lat"])) if spec.get("lat") else None
    lon = to_float(get_path(record, spec["lon"])) if spec.get("lon") else None
    ibge = field_text(record, spec.get("ibge_code"))
    return StationRef(
        provedor=provedor,
        codigo=codigo,
        nome=field_text(record, spec.get("nome")),
        tipo=field_text(record, spec.get("tipo")),
        ibge_code=ibge.zfill(7) if ibge else None,
        lat=lat,
        lon=lon,
    )


def parse_observations(records: Iterable[dict], mapping: dict, provedor: str) -> ParseResult:
    """mapping: {station: {...}, timestamp: {...}, values: {variavel: campo}, null_tokens: [...], vazio_e_zero: bool}"""
    out = ParseResult()
    nulls = tuple(mapping.get("null_tokens", DEFAULT_NULL_TOKENS))
    for rec in records:
        try:
            station = _station(rec, mapping["station"], provedor)
            ts = parse_ts(rec, mapping["timestamp"])
            if ts is None:
                raise MappingError("registro sem data/hora")
            got = 0
            for variavel, campo in mapping["values"].items():
                valor = to_float(get_path(rec, campo), nulls)
                if valor is not None:
                    out.records.append(Observation(station, variavel, ts, valor))
                    got += 1
            # vazio_e_zero: a fonte deixa em branco o que é zero (CEMADEN); a leitura vale mesmo sem valor
            if got or mapping.get("vazio_e_zero"):
                out.readings.append(Reading(station, ts))
            else:
                out.rejected.append(Rejected("sem valores", _snippet(rec)))
        except MappingError as exc:
            out.rejected.append(Rejected(str(exc), _snippet(rec)))
    return out


def _geometry(rec: dict, spec: dict | str | None) -> dict | None:
    if spec is None:
        return None
    if isinstance(spec, str):
        spec = {"field": spec}
    raw = get_path(rec, spec["field"])
    if raw in (None, ""):
        return None
    geom = json.loads(raw) if isinstance(raw, str) else raw
    if not isinstance(geom, dict) or "type" not in geom:
        raise MappingError("geometria inválida")
    return geom


def parse_alerts(records: Iterable[dict], mapping: dict, provedor: str) -> ParseResult:
    out = ParseResult()
    for rec in records:
        try:
            codigo = field_text(rec, mapping["id"])
            inicio = parse_ts(rec, mapping["inicio"])
            if not codigo or inicio is None:
                raise MappingError("aviso sem código ou início")
            ibge_spec = mapping.get("ibge_codes")
            codes: tuple[str, ...] = ()
            if ibge_spec:
                raw = get_path(rec, ibge_spec["field"])
                if isinstance(raw, list):
                    codes = tuple(str(c).strip() for c in raw if str(c).strip())
                elif raw:
                    codes = tuple(c.strip() for c in str(raw).split(ibge_spec.get("split", ",")) if c.strip())
                codes = tuple(c for c in codes if c.isdigit() and len(c) == 7)
            out.records.append(ExternalAlert(
                provedor=provedor,
                codigo_externo=codigo,
                inicio=inicio,
                fim=parse_ts(rec, mapping["fim"]) if mapping.get("fim") else None,
                severidade=field_text(rec, mapping.get("severidade")) or "atencao",
                evento=field_text(rec, mapping.get("evento")),
                descricao=field_text(rec, mapping.get("descricao")),
                ibge_codes=codes,
                geometry=_geometry(rec, mapping.get("geometry")),
                raw=rec if mapping.get("keep_raw", True) else None,
            ))
        except (MappingError, json.JSONDecodeError) as exc:
            out.rejected.append(Rejected(str(exc), _snippet(rec)))
    return out


def parse_risk_areas(records: Iterable[dict], mapping: dict) -> ParseResult:
    out = ParseResult()
    for rec in records:
        try:
            geom = _geometry(rec, mapping.get("geometry", "@geometry"))
            if geom is None:
                raise MappingError("área sem geometria")
            grau = field_text(rec, mapping["grau"])
            if grau not in GRADE_ORDER:
                raise MappingError(f"grau de risco inválido: {grau!r}")
            origem_id = field_text(rec, mapping.get("id", "@id"))
            if not origem_id:
                raise MappingError("área sem identificador")
            ibge = field_text(rec, mapping.get("ibge_code"))
            cobrade = tuple(c for c in (field_text(rec, f) for f in mapping.get("cobrade", [])) if c)
            out.records.append(RiskAreaRecord(
                origem_id=origem_id,
                grau=grau,
                geometry=geom,
                ibge_code=ibge.zfill(7) if ibge else None,
                municipio=field_text(rec, mapping.get("municipio")),
                uf=field_text(rec, mapping.get("uf")),
                pessoas=to_int(get_path(rec, mapping["pessoas"])) if mapping.get("pessoas") else None,
                domicilios=to_int(get_path(rec, mapping["domicilios"])) if mapping.get("domicilios") else None,
                edificacoes=to_int(get_path(rec, mapping["edificacoes"])) if mapping.get("edificacoes") else None,
                data_referencia=parse_date(rec, mapping.get("data_referencia")),
                tipologia=field_text(rec, mapping.get("tipologia")),
                cobrade=cobrade,
                descricao=field_text(rec, mapping.get("descricao")),
            ))
        except MappingError as exc:
            out.rejected.append(Rejected(str(exc), _snippet({k: v for k, v in rec.items() if k != "@geometry"})))
    return out


def parse_for_target(target: str, records: list[dict], mapping: dict, provedor: str) -> ParseResult:
    if target == "observations":
        return parse_observations(records, mapping, provedor)
    if target == "external_alerts":
        return parse_alerts(records, mapping, provedor)
    if target == "risk_areas":
        return parse_risk_areas(records, mapping)
    raise MappingError(f"target ainda não suportado: {target}")
