"""Os mappings do catálogo real lidos contra respostas com a estrutura das fontes reais."""

from __future__ import annotations

from datetime import UTC, datetime

from conftest import catalog_source, fixture_bytes

from saracura_worker.connectors import decoder_for
from saracura_worker.models import ExternalAlert, Observation, RiskAreaRecord
from saracura_worker.parsers import parse_for_target


def parse(slug: str, fixture: str):
    src = catalog_source(slug)
    records = decoder_for(src.kind)(fixture_bytes(fixture), src.mapping)
    return parse_for_target(src.target, records, src.mapping, src.provedor)


def test_cemaden_acumulados():
    result = parse("cemaden-mapa-pluviometros", "cemaden_sp.json")
    obs = [r for r in result.records if isinstance(r, Observation)]
    diadema = {o.variavel: o.valor for o in obs if o.station.codigo == "4059"}
    assert diadema["chuva_acum_1h"] == 2.4
    assert diadema["chuva_acum_12h"] == 9.8  # vírgula decimal
    assert diadema["chuva_acum_72h"] == 85.3
    assert obs[0].station.ibge_code == "3513801"
    assert obs[0].ts == datetime(2026, 10, 27, 14, 50, tzinfo=UTC)
    # estação só com "-" não teve chuva: não vira observação, mas a leitura conta (vazio_e_zero)
    assert not any(o.station.codigo == "13671" for o in obs)
    assert {r.station.codigo for r in result.readings} == {"4059", "13671", "8686"}
    assert not result.rejected


def test_inmet_avisos():
    result = parse("inmet-avisos", "inmet_avisos.json")
    [alert] = result.records
    assert isinstance(alert, ExternalAlert)
    assert alert.codigo_externo == "urn:oid:2.49.0.0.76.0.2026.28567.1"
    assert alert.severidade == "alerta"
    assert alert.ibge_codes == ("3513801", "3548708")
    assert alert.geometry["type"] == "Polygon"
    # 08:33 em Brasília = 11:33 UTC
    assert alert.inicio == datetime(2026, 10, 27, 11, 33, tzinfo=UTC)
    assert alert.fim == datetime(2026, 10, 28, 2, 59, tzinfo=UTC)
    assert alert.descricao == "Chuva entre 30 e 60 mm/h.; Risco de alagamentos."


def test_ana_telemetria_xml():
    result = parse("ana-telemetria", "ana_telemetria.xml")
    obs = [r for r in result.records if isinstance(r, Observation)]
    assert len(obs) == 5  # 3 variáveis + 2 (vazão vazia no segundo registro)
    first = [o for o in obs if o.ts == datetime(2026, 10, 27, 13, 45, tzinfo=UTC)]
    assert {o.variavel: o.valor for o in first} == {"nivel_cm": 528.0, "vazao_m3s": 501.62, "chuva_mm": 0.0}
    assert all(o.station.provedor == "ana" and o.station.codigo == "58974000" for o in obs)


def test_sgb_setores():
    result = parse("sgb-setorizacao-risco", "sgb_risco.geojson")
    areas = [r for r in result.records if isinstance(r, RiskAreaRecord)]
    assert len(areas) == 2
    a = areas[0]
    assert (a.origem_id, a.grau, a.pessoas, a.municipio, a.uf) == ("19738", "muito_alto", 152, "Tramandaí", "RS")
    assert a.data_referencia.date().isoformat() == "2024-03-13"
    assert a.cobrade == ("1.2.1.0.0",)
    assert areas[1].geometry["type"] == "Polygon"


def test_mapping_quebrado_vira_rejeicao_com_motivo():
    src = catalog_source("inmet-avisos")
    mapping = {**src.mapping, "inicio": {"fields": ["data_inicio"], "formats": ["%d/%m/%Y"], "tz": "UTC"}}
    records = decoder_for(src.kind)(fixture_bytes("inmet_avisos.json"), mapping)
    result = parse_for_target(src.target, records, mapping, src.provedor)
    assert not result.records
    assert "não bate com nenhum formato" in result.rejected[0].motivo


def test_previsao_inmet():
    from datetime import date

    from saracura_worker import previsao

    assert previsao.classificar("Muitas nuvens") == "sem"
    assert previsao.classificar("Muitas nuvens com possibilidade de chuva isolada") == "possivel"
    assert previsao.classificar("Muitas nuvens com chuva isolada") == "chuva"
    assert previsao.classificar("Pancadas de chuva e trovoadas") == "forte"
    assert previsao.classificar(None) == "sem"

    p = previsao.parse(fixture_bytes("inmet_previsao.json"), "2916401")
    # 2 dias com manhã, tarde e noite + 3 dias inteiros
    assert [x["periodo"] for x in p] == ["manha", "tarde", "noite"] * 2 + ["dia"] * 3
    assert p[0]["dia"] == date(2026, 10, 28) and p[0]["temp_max"] == 24 and p[0]["vento"] == "Fracos S-SE"
    assert p[5]["chuva"] == "chuva" and p[3]["chuva"] == "possivel"
    assert previsao.parse(fixture_bytes("inmet_previsao.json"), "0000000") == []


def test_locais_cnes_e_cnefe():
    from saracura_worker import locais

    assert locais.nome_bonito("USF DR AGNALDO AGUIAR DE SOUZA") == "USF Dr Agnaldo Aguiar de Souza"
    assert locais.nome_bonito("UNIDADE DE SAUDE DA FAMILIA 15 ARNALDO") == "Unidade de Saude da Familia 15 Arnaldo"

    saude = list(locais.parse_cnes(fixture_bytes("cnes_estabelecimentos.zip"), {"291640": "2916401"}))
    nomes = {x.nome for x in saude}
    assert "Hospital Cristo Redentor" in nomes
    assert all(x.ibge_code == "2916401" and x.tipo == "saude" for x in saude)
    # desabilitada (motivo de desativação) e coordenada de 3 casas (centro da cidade) ficam de fora
    assert "Unidade de Saude da Familia 15 Arnaldo Teixeira II" not in nomes
    assert not any(x.lat == -15.249 for x in saude)
    hospital = next(x for x in saude if x.nome == "Hospital Cristo Redentor")
    assert hospital.subtipo == "Hospital" and hospital.origem == "cnes"

    escolas = list(locais.parse_cnefe(fixture_bytes("cnefe_2916401.zip"), "2916401"))
    # layout real do CNEFE 2022 (conferido no arquivo de Itapetinga): só a espécie 4, estabelecimento de ensino
    # "AUTO SAO JOSE" é autoescola: fica de fora
    assert len(escolas) == 4 and escolas[0].nome == "Escola Municipal Clero Pedreira"
    assert "Auto Sao Jose" not in {x.nome for x in escolas}
    assert escolas[0].endereco == "Rua 15 de Novembro, Clerolandia"
    assert escolas[1].endereco == "Travessa Porto Alegre, 40, Nova Itapetinga"
    assert (escolas[0].lat, escolas[0].lon) == (-15.243514, -40.225996)
