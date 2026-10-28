"""Locais monitorados públicos: unidades de saúde (CNES) e escolas (CNEFE do Censo 2022, IBGE).

O CNES vem num arquivo nacional (~50 MB, atualizado pelo Ministério da Saúde) e entra para o Brasil todo,
recarregado a cada 30 dias. O CNEFE tem um arquivo por município, então só os municípios de clientes, logo que
entram e depois uma vez por ano. Os locais cadastrados pela equipe (abrigos etc.) não
são tocados aqui.
"""

from __future__ import annotations

import csv
import io
import logging
import re
import time
import zipfile
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass

import psycopg

from .http import FetchError, RawResponse, fetch

log = logging.getLogger("saracura.locais")

CNES_URL = "https://s3.sa-east-1.amazonaws.com/ckan.saude.gov.br/CNES/cnes_estabelecimentos.zip"
CNEFE_BASE = ("https://ftp.ibge.gov.br/Cadastro_Nacional_de_Enderecos_para_Fins_Estatisticos/"
              "Censo_Demografico_2022/Arquivos_CNEFE/CSV/Municipio/")
RECARGA_DIAS = 30  # CNES
RECARGA_CNEFE_DIAS = 365  # o CNEFE é do Censo 2022 e quase não muda
ESPERA_S = 24 * 3600  # um município só é tentado de novo depois de 24 h (deu certo ou não)

# Tipos de unidade do CNES que importam numa emergência (o resto são consultórios, laboratórios etc.)
TIPOS_CNES = {
    "1": "Posto de saúde",
    "2": "UBS",
    "4": "Policlínica",
    "5": "Hospital",
    "7": "Hospital especializado",
    "15": "Unidade mista",
    "20": "Pronto-socorro",
    "21": "Pronto-socorro especializado",
    "62": "Hospital-dia",
    "73": "Pronto atendimento (UPA)",
}
# Postos, UBS, policlínicas e hospitais-dia só do SUS: os particulares desses tipos são, quase sempre, clínicas.
# Hospitais e pronto-socorros entram todos (numa emergência o particular também atende).
SO_SUS = {"1", "2", "4", "62"}
CNEFE_ENSINO = "4"  # COD_ESPECIE: estabelecimento de ensino
# O CNEFE marca como "ensino" também curso livre, reforço e autoescola: não servem de referência numa emergência
NAO_ESCOLA = re.compile(
    r"\b(CURSOS?|REFORCO|AUTO|AUTOESCOLA|CFC|IDIOMAS?|INGLES|ESPANHOL|INFORMATICA|MUSICA|DANCA|BALLET|BALE|"
    r"NATACAO|ACADEMIA|PREPARATORIO|CONCURSOS?|TREINAMENTOS?|CONDUTORES|EXPLICADORA|BANCA|BELEZA|ESTETICA)\b"
)

_SIGLAS = {"UBS", "USF", "UPA", "CAPS", "PSF", "ESF", "SAMU", "CEO", "APAE", "EMEF", "EMEI", "CMEI", "CEI", "II", "III"}
_MINUSC = {"de", "da", "do", "das", "dos", "e", "a", "o", "em", "na", "no"}

_tentado_em: dict[str, float] = {}


@dataclass
class Local:
    tipo: str
    subtipo: str | None
    nome: str
    endereco: str | None
    origem: str
    origem_id: str
    ibge_code: str
    lat: float
    lon: float


def nome_bonito(s: str) -> str:
    """'USF DR AGNALDO AGUIAR' -> 'USF Dr Agnaldo Aguiar' (as bases públicas vêm em maiúsculas)."""
    out = []
    for i, w in enumerate(s.split()):
        lw = w.lower()
        if w in _SIGLAS or any(c.isdigit() for c in w):
            out.append(w)
        elif i > 0 and lw in _MINUSC:
            out.append(lw)
        else:
            out.append(lw[:1].upper() + lw[1:])
    return " ".join(out)


def _coord(v: str | None) -> float | None:
    try:
        x = float((v or "").replace(",", "."))
    except ValueError:
        return None
    return x if x else None


def _exata(lat: str, lon: str) -> bool:
    """Coordenada com 3 casas ou menos é o centro da cidade ou chute: fica de fora (cairia no setor errado)."""
    casas = [len(v.split(".")[1]) if "." in v else 0 for v in (lat.replace(",", "."), lon.replace(",", "."))]
    return min(casas) >= 4


def parse_cnes(zip_bytes: bytes, municipios: dict[str, str]) -> Iterator[Local]:
    """municipios: código IBGE de 6 dígitos (o do CNES) -> de 7."""
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
        nome = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        with z.open(nome) as f:
            for r in csv.DictReader(io.TextIOWrapper(f, encoding="latin-1", newline=""), delimiter=";"):
                ibge = municipios.get(r.get("CO_IBGE") or "")
                subtipo = TIPOS_CNES.get((r.get("TP_UNIDADE") or "").lstrip("0"))
                if not ibge or not subtipo or (r.get("CO_MOTIVO_DESAB") or "").strip():
                    continue
                tipo = (r.get("TP_UNIDADE") or "").lstrip("0")
                if tipo in SO_SUS and (r.get("CO_AMBULATORIAL_SUS") or "").strip().upper() != "SIM":
                    continue
                lat_s, lon_s = r.get("NU_LATITUDE") or "", r.get("NU_LONGITUDE") or ""
                lat, lon = _coord(lat_s), _coord(lon_s)
                if lat is None or lon is None or not _exata(lat_s, lon_s):
                    continue
                endereco = " ".join(x for x in (r.get("NO_LOGRADOURO"), r.get("NU_ENDERECO")) if x) or None
                if endereco and r.get("NO_BAIRRO"):
                    endereco += f", {r['NO_BAIRRO']}"
                yield Local("saude", subtipo, nome_bonito(r.get("NO_FANTASIA") or r.get("NO_RAZAO_SOCIAL") or "Unidade de saúde"),
                            nome_bonito(endereco) if endereco else None, "cnes", r["CO_CNES"], ibge, lat, lon)


def parse_cnefe(zip_bytes: bytes, ibge: str) -> Iterator[Local]:
    """Estabelecimentos de ensino do CNEFE de um município (um endereço pode ter mais de uma escola)."""
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
        nome = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        with z.open(nome) as f:
            raw = f.read()
    texto = raw.decode("utf-8") if _utf8(raw) else raw.decode("latin-1")
    for r in csv.DictReader(io.StringIO(texto), delimiter=";"):
        r = {k.strip().upper(): (v or "").strip() for k, v in r.items() if k}
        if r.get("COD_ESPECIE") != CNEFE_ENSINO:
            continue
        lat, lon = _coord(r.get("LATITUDE")), _coord(r.get("LONGITUDE"))
        if lat is None or lon is None:
            continue
        rua = " ".join(x for x in (r.get("NOM_TIPO_SEGLOGR"), r.get("NOM_TITULO_SEGLOGR"), r.get("NOM_SEGLOGR")) if x)
        # sem número: NUM_ENDERECO = 0 e DSC_MODIFICADOR = SN; DSC_LOCALIDADE é o bairro
        endereco = ", ".join(x for x in (rua, r.get("NUM_ENDERECO"), r.get("DSC_LOCALIDADE")) if x and x != "0") or None
        nome_escola = r.get("DSC_ESTABELECIMENTO") or "Escola"
        if NAO_ESCOLA.search(nome_escola.upper()):
            continue
        yield Local("escola", None, nome_bonito(nome_escola), nome_bonito(endereco) if endereco else None, "cnefe",
                    f"{r.get('COD_UNICO_ENDERECO')}:{nome_escola}", ibge, lat, lon)


def _utf8(b: bytes) -> bool:
    try:
        b.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def gravar(conn: psycopg.Connection, origem: str, ibges: Iterable[str], locais: list[Local]) -> int:
    """Substitui os locais públicos de uma origem nos municípios dados (o que sumiu da base sai).

    COPY numa tabela temporária e um upsert só: o CNES do Brasil todo tem dezenas de milhares de unidades.
    """
    unicos = {loc.origem_id: loc for loc in locais}
    with conn.cursor() as cur:
        cur.execute("""
            create temp table _locais (ibge_code char(7), tipo asset_kind, subtipo text, nome text, endereco text,
                                       origem_id text, lon double precision, lat double precision) on commit drop
        """)
        with cur.copy("copy _locais from stdin") as cp:
            for x in unicos.values():
                cp.write_row((x.ibge_code, x.tipo, x.subtipo, x.nome[:300], x.endereco, x.origem_id, x.lon, x.lat))
        cur.execute("""
            insert into exposed_assets (ibge_code, tipo, subtipo, nome, endereco, origem, origem_id, geom)
            select l.ibge_code, l.tipo, l.subtipo, l.nome, l.endereco, %s, l.origem_id,
                   st_setsrid(st_makepoint(l.lon, l.lat), 4326)
            from _locais l join municipalities m using (ibge_code)
            on conflict (origem, origem_id) do update
              set ibge_code = excluded.ibge_code, tipo = excluded.tipo, subtipo = excluded.subtipo,
                  nome = excluded.nome, endereco = excluded.endereco, geom = excluded.geom
              -- recarga mensal: só regrava o que mudou (cada regravação ocupa espaço até o vacuum)
              where (exposed_assets.ibge_code, exposed_assets.tipo, exposed_assets.subtipo, exposed_assets.nome,
                     exposed_assets.endereco, st_astext(exposed_assets.geom))
                    is distinct from (excluded.ibge_code, excluded.tipo, excluded.subtipo, excluded.nome,
                                      excluded.endereco, st_astext(excluded.geom))
        """, (origem,))
        n = cur.rowcount
        cur.execute("""
            delete from exposed_assets x
            where x.org_id is null and x.origem = %s and x.ibge_code = any (%s)
              and not exists (select 1 from _locais l where l.origem_id = x.origem_id)
        """, (origem, list(ibges)))
    return n


def _cnefe_url(ibge: str, fetcher: Callable[..., RawResponse]) -> str:
    """O nome do arquivo leva o nome do município; acha na listagem da pasta da UF."""
    raiz = fetcher(CNEFE_BASE, timeout=60).body.decode("utf-8", "replace")
    pasta = re.search(rf'href="({ibge[:2]}_[A-Z]{{2}}/)"', raiz)
    if not pasta:
        raise ValueError(f"pasta da UF {ibge[:2]} não encontrada no CNEFE")
    lista = fetcher(CNEFE_BASE + pasta.group(1), timeout=60).body.decode("utf-8", "replace")
    arq = re.search(rf'href="({ibge}[^"]*\.zip)"', lista, re.IGNORECASE)
    if not arq:
        raise ValueError(f"arquivo do município {ibge} não encontrado no CNEFE")
    return CNEFE_BASE + pasta.group(1) + arq.group(1)


def _recente(cur: psycopg.Cursor, origem: str, dias: int, ibge: str | None = None) -> bool:
    cur.execute("""
        select exists (select 1 from exposed_assets
                       where org_id is null and origem = %s and (%s::text is null or ibge_code = %s)
                         and updated_at > now() - make_interval(days => %s))
    """, (origem, ibge, ibge, dias))
    return cur.fetchone()[0]


def _pode_tentar(chave: str, forcar: bool, agora: float) -> bool:
    if forcar or agora - _tentado_em.get(chave, -ESPERA_S) >= ESPERA_S:
        _tentado_em[chave] = agora
        return True
    return False


def coletar(conn: psycopg.Connection, fetcher: Callable[..., RawResponse] = fetch, forcar: bool = False,
            ibges: list[str] | None = None) -> dict[str, int]:
    """Saúde do Brasil todo (um arquivo, a cada 30 dias) e escolas dos municípios de clientes (uma vez por ano)."""
    rep = {"saude": 0, "escolas": 0, "municipios": 0, "erros": 0}
    agora = time.monotonic()
    with conn.cursor() as cur:
        cur.execute("select to_regprocedure('area_places(uuid,uuid)') is not null")
        if not cur.fetchone()[0]:  # antes da migration 21
            return rep
        cnes = (forcar or not _recente(cur, "cnes", RECARGA_DIAS)) and _pode_tentar("cnes", forcar, agora)
        cur.execute("select distinct ibge_code from org_municipalities order by 1")
        clientes = [r[0] for r in cur.fetchall() if ibges is None or r[0] in ibges]
        pendentes = [i for i in clientes
                     if (forcar or not _recente(cur, "cnefe", RECARGA_CNEFE_DIAS, i)) and _pode_tentar(i, forcar, agora)]
        if cnes:
            cur.execute("select ibge_code from municipalities")
            municipios = {r[0][:6]: r[0] for r in cur.fetchall()}
    conn.commit()

    if cnes:
        try:
            dados = fetcher(CNES_URL, timeout=600).body
            rep["saude"] = gravar(conn, "cnes", municipios.values(), list(parse_cnes(dados, municipios)))
            conn.commit()
        except (FetchError, ValueError, zipfile.BadZipFile, StopIteration) as exc:
            conn.rollback()
            log.warning("CNES: %s", exc)
            rep["erros"] += 1
    for ibge in pendentes:
        try:
            escolas = list(parse_cnefe(fetcher(_cnefe_url(ibge, fetcher), timeout=300).body, ibge))
            rep["escolas"] += gravar(conn, "cnefe", [ibge], escolas)
            rep["municipios"] += 1
            conn.commit()
        except (FetchError, ValueError, zipfile.BadZipFile, StopIteration) as exc:
            conn.rollback()
            log.warning("CNEFE %s: %s", ibge, exc)
            rep["erros"] += 1
    if cnes or pendentes:
        log.info("locais: %s", rep)
    return rep
