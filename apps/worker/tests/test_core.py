"""Validação, regras e montagem de requisições: funções puras."""

from __future__ import annotations

from datetime import timedelta

import pytest
from conftest import NOW, catalog_source

from saracura_worker.models import ExternalAlert, Observation, ParseResult, Reading, StationRef
from saracura_worker.rules import Rule, RuleError, evaluate, matches
from saracura_worker.sources import SourceConfigError, build_requests
from saracura_worker.validate import validate

ST = StationRef("cemaden", "1")


def obs(variavel="chuva_acum_1h", valor=1.0, ts=NOW):
    return Observation(ST, variavel, ts, valor)


# --- validação ---------------------------------------------------------------

@pytest.mark.parametrize("record, motivo", [
    (obs(ts=NOW + timedelta(hours=3)), "futuro"),
    (obs(ts=NOW - timedelta(hours=7)), "antigo"),
    (obs(valor=-1), "negativa"),
    (obs(valor=900), "limite físico"),
])
def test_validate_rejeita(record, motivo):
    out = validate(ParseResult([record]), NOW, max_age=timedelta(hours=6))
    assert not out.records and motivo in out.rejected[0].motivo


def test_validate_aceita_dado_bom():
    out = validate(ParseResult([obs(), obs("nivel_cm", 900)]), NOW, max_age=timedelta(hours=6))
    assert len(out.records) == 2 and not out.rejected


def test_validate_filtra_leituras_pela_data():
    lidas = [Reading(ST, NOW), Reading(ST, NOW - timedelta(hours=7)), Reading(ST, NOW + timedelta(hours=3))]
    out = validate(ParseResult(readings=lidas), NOW, max_age=timedelta(hours=6))
    assert out.readings == [Reading(ST, NOW)]


# --- regras ------------------------------------------------------------------

REGRAS = [
    Rule("r1", "Atenção 24h", {"metric": "chuva_24h", "op": ">=", "value": 40}, "atencao", 10),
    Rule("r2", "Alerta 72h em área alta",
         {"all": [{"metric": "chuva_72h", "op": ">=", "value": 80},
                  {"metric": "grau", "op": ">=", "value": "alto"}]}, "alerta", 20),
    Rule("r3", "Aviso INMET vermelho",
         {"metric": "severidade_externa", "op": "==", "value": "alerta_maximo"}, "alerta_maximo", 30),
]


def test_regra_maior_nivel_vence():
    d = evaluate(REGRAS, {"chuva_24h": 50, "chuva_72h": 90, "grau": "muito_alto", "severidade_externa": "normal"})
    assert (d.nivel, d.rule_id) == ("alerta", "r2")
    assert d.motivo["regra"] == "Alerta 72h em área alta"


def test_regra_grau_ordinal():
    assert not matches(REGRAS[1].condicao, {"chuva_72h": 90, "grau": "medio"})


def test_sem_dado_nao_dispara():
    assert evaluate(REGRAS, {"grau": "alto"}).nivel == "normal"


def test_regra_invalida_falha_alto():
    with pytest.raises(RuleError):
        matches({"metric": "grau", "op": ">=", "value": "altissimo"}, {"grau": "alto"})
    with pytest.raises(RuleError):
        matches({"metric": "chuva_1h", "op": "~", "value": 1}, {"chuva_1h": 2})


def test_any_e_not():
    cond = {"any": [{"metric": "chuva_1h", "op": ">", "value": 30},
                    {"not": {"metric": "severidade_externa", "op": "==", "value": "normal"}}]}
    assert matches(cond, {"chuva_1h": 5, "severidade_externa": "atencao"})
    assert not matches(cond, {"chuva_1h": 5, "severidade_externa": "normal"})


# --- requisições -------------------------------------------------------------

def test_requisicoes_por_uf():
    reqs = build_requests(catalog_source("cemaden-mapa-pluviometros"), NOW)
    assert len(reqs) == 27
    assert reqs[-1].url.endswith("uf=TO")


def test_janela_de_datas_no_fuso_da_fonte():
    [req] = build_requests(catalog_source("ana-telemetria"), NOW)
    assert "dataInicio=26/10/2026&dataFim=27/10/2026" in req.url


def test_paginacao_wfs():
    [req] = build_requests(catalog_source("sgb-setorizacao-risco"), NOW, start_index=2000)
    assert "count=1000&startIndex=2000" in req.url


def test_segredo_vem_do_ambiente():
    src = catalog_source("inmet-avisos", auth={"type": "bearer", "secret_ref": "INMET_TOKEN"})
    with pytest.raises(SourceConfigError, match="INMET_TOKEN"):
        build_requests(src, NOW, env={})
    [req] = build_requests(src, NOW, env={"INMET_TOKEN": "abc"})
    assert req.headers == {"Authorization": "Bearer abc"}
    assert "abc" not in req.url

    q = catalog_source("inmet-avisos", auth={"type": "query_token", "secret_ref": "T", "param": "key"})
    [req] = build_requests(q, NOW, env={"T": "xyz"})
    assert req.url.endswith("?key=xyz")


def test_placeholder_sem_valor():
    src = catalog_source("inmet-avisos", endpoint="https://x/{cidade}")
    with pytest.raises(SourceConfigError, match="cidade"):
        build_requests(src, NOW)


# --- frescor -----------------------------------------------------------------

def test_newest_ts_nao_passa_da_hora_da_coleta():
    # Aviso do INMET que começa amanhã não pode fazer a fonte parecer "com dado do futuro".
    aviso = ExternalAlert("inmet", "urn:1", NOW + timedelta(days=1), None, "atencao")
    result = ParseResult(records=[obs(ts=NOW - timedelta(minutes=10)), aviso])
    assert result.newest_ts(NOW) == NOW
    assert result.newest_ts() == NOW + timedelta(days=1)
    assert ParseResult(records=[obs(ts=NOW - timedelta(minutes=10))]).newest_ts(NOW) == NOW - timedelta(minutes=10)


def test_locais_no_email():
    from saracura_worker.notify import locais_texto

    assert locais_texto(None) == ""
    texto = locais_texto([
        {"tipo": "abrigo", "nome": "Ginásio", "subtipo": None, "dentro": False, "nivel": "alerta"},
        {"tipo": "saude", "nome": "USF Centro", "subtipo": "UBS", "dentro": True, "nivel": "atencao"},
    ] + [{"tipo": "escola", "nome": f"Escola {i}", "dentro": True, "nivel": "atencao"} for i in range(12)])
    assert "· Abrigo: Ginásio, a menos de 100 m do setor em alerta" in texto
    assert "· Saúde: USF Centro (UBS), dentro do setor em atenção" in texto
    assert texto.endswith("· e mais 2 locais (veja no painel)")
    ativo = locais_texto([{"tipo": "ativo_empresa", "nome": "CD Serra", "dentro": False, "nivel": "alerta"}])
    assert "· Ativo: CD Serra, a menos de 500 m do setor em alerta" in ativo
