from __future__ import annotations

from conftest import fixture_bytes

from saracura_worker.enso import parse_oni


def test_parse_oni_mes_central_e_valores():
    linhas = parse_oni(fixture_bytes("noaa_oni.txt"))
    # cabeçalho, trimestre desconhecido e valor de preenchimento ficam de fora
    assert len(linhas) == 10
    primeiro = linhas[0]
    assert (primeiro.ano, primeiro.mes, primeiro.trimestre, primeiro.anomalia) == (1950, 1, "DJF", -1.53)
    # NDJ é o mês central dezembro do próprio ano da linha
    ndj = next(o for o in linhas if o.trimestre == "NDJ" and o.ano == 2015)
    assert ndj.mes == 12 and ndj.anomalia == 2.6
    assert max(o.anomalia for o in linhas) == 2.6


def test_parse_oni_ignora_texto_estranho():
    assert parse_oni(b"<html>erro</html>") == []
    assert parse_oni(b"  DJF 2026   26,1  -0,4\n") == []
