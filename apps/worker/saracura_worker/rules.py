"""Motor de regras: decide o nível de uma área a partir das métricas atuais.

Condição (JSON salvo em rules.condicao):
  {"all": [...]} | {"any": [...]} | {"not": {...}} | {"metric": "chuva_72h", "op": ">=", "value": 80}

Métricas disponíveis: chuva_1h, chuva_24h, chuva_72h, chuva_96h, estacoes_usadas,
grau (baixo < medio < alto < muito_alto), severidade_externa (normal < atencao < alerta < alerta_maximo).

Funções puras: nada aqui acessa banco ou rede.
"""

from __future__ import annotations

import operator
from dataclasses import dataclass
from typing import Any

from .parsers import GRADE_ORDER, LEVEL_ORDER

OPS = {">": operator.gt, ">=": operator.ge, "<": operator.lt, "<=": operator.le,
       "==": operator.eq, "!=": operator.ne}
ORDINALS = {"grau": GRADE_ORDER, "severidade_externa": LEVEL_ORDER}


class RuleError(ValueError):
    pass


@dataclass(frozen=True)
class Rule:
    id: str
    nome: str
    condicao: dict[str, Any]
    nivel: str
    prioridade: int = 100


@dataclass(frozen=True)
class Decision:
    nivel: str
    rule_id: str | None
    motivo: dict[str, Any]


def _ordinal(metric: str, value: Any) -> Any:
    scale = ORDINALS.get(metric)
    if scale is None or value is None:
        return value
    if value not in scale:
        raise RuleError(f"valor {value!r} inválido para {metric}; use {scale}")
    return scale.index(value)


def matches(cond: dict[str, Any], metrics: dict[str, Any]) -> bool:
    if "all" in cond:
        return all(matches(c, metrics) for c in cond["all"])
    if "any" in cond:
        return any(matches(c, metrics) for c in cond["any"])
    if "not" in cond:
        return not matches(cond["not"], metrics)
    try:
        metric, op, expected = cond["metric"], cond["op"], cond["value"]
    except KeyError as exc:
        raise RuleError(f"condição incompleta: {cond}") from exc
    if op not in OPS:
        raise RuleError(f"operador inválido: {op}")
    current = metrics.get(metric)
    if current is None:  # sem dado nunca dispara regra (e o painel mostra a falta de dado)
        return False
    return OPS[op](_ordinal(metric, current), _ordinal(metric, expected))


def evaluate(rules: list[Rule], metrics: dict[str, Any]) -> Decision:
    """Maior nível vence; empate fica com a regra de menor `prioridade`."""
    best: Decision = Decision("normal", None, {"metricas": metrics})
    for rule in sorted(rules, key=lambda r: r.prioridade):
        if rule.nivel not in LEVEL_ORDER:
            raise RuleError(f"regra {rule.nome}: nível inválido {rule.nivel!r}")
        if matches(rule.condicao, metrics) and LEVEL_ORDER.index(rule.nivel) > LEVEL_ORDER.index(best.nivel):
            best = Decision(rule.nivel, rule.id, {"regra": rule.nome, "condicao": rule.condicao,
                                                  "metricas": metrics})
    return best
