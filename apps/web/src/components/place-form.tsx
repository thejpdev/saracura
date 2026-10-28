"use client";

import { useState, useTransition } from "react";
import { ActionForm } from "@/components/action-form";
import { TIPO_LOCAL } from "@/components/place-list";
import { PointMap, type Ponto } from "@/components/point-map";
import { buscarLocais, salvarLocal } from "@/app/painel/actions";
import type { OrgPlaces, PlaceHit, PlaceKind } from "@/lib/types";

const TIPOS: PlaceKind[] = ["abrigo", "saude", "escola", "outro"];
type Proprio = OrgPlaces["proprios"][number];
type Endereco = { nome: string; lat: number; lon: number };

/**
 * Busca de endereço no OpenStreetMap (Nominatim), feita pelo navegador de quem cadastra, só ao clicar em Buscar:
 * a política de uso pede no máximo 1 busca por segundo e nada de autocompletar.
 */
async function geocodificar(q: string, municipio: string): Promise<Endereco[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({
    q: `${q}, ${municipio}, Brasil`,
    format: "jsonv2",
    limit: "5",
    countrycodes: "br",
    "accept-language": "pt-BR",
  }).toString();
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Nominatim ${r.status}`);
  const data = (await r.json()) as { display_name: string; lat: string; lon: string }[];
  return data.map((d) => ({ nome: d.display_name, lat: Number(d.lat), lon: Number(d.lon) }));
}

/**
 * Cadastro ou edição de um local da equipe. A localização sai de um local que já existe (escolas e unidades de
 * saúde), de um endereço ou do GPS do celular, e é conferida num mapinha com o pino arrastável.
 */
export function PlaceForm({
  orgId,
  municipios,
  place,
}: {
  orgId: string;
  municipios: { nome: string; uf: string }[];
  place?: Proprio;
}) {
  const [nome, setNome] = useState(place?.nome ?? "");
  const [tipo, setTipo] = useState<PlaceKind>(place?.tipo ?? "abrigo");
  const [subtipo, setSubtipo] = useState(place?.subtipo ?? "");
  const [endereco, setEndereco] = useState(place?.endereco ?? "");
  const [ponto, setPonto] = useState<Ponto | null>(place ? { lat: place.lat, lon: place.lon } : null);
  const [mun, setMun] = useState(0);
  const [q, setQ] = useState("");
  const [locais, setLocais] = useState<PlaceHit[] | null>(null);
  const [enderecos, setEnderecos] = useState<Endereco[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [buscando, startBusca] = useTransition();
  const id = place?.id ?? "novo";
  const m = municipios[mun] ?? municipios[0];

  const buscar = () => {
    const termo = q.trim();
    if (termo.length < 2) return;
    setAviso(null);
    startBusca(async () => {
      const [l, e] = await Promise.allSettled([
        buscarLocais(orgId, termo),
        m ? geocodificar(termo, `${m.nome}, ${m.uf}`) : Promise.resolve([]),
      ]);
      setLocais(l.status === "fulfilled" ? l.value : []);
      setEnderecos(e.status === "fulfilled" ? e.value : []);
      if (e.status === "rejected") setAviso("A busca de endereço não respondeu agora. Tente de novo ou use o mapa.");
    });
  };

  const usarLocal = (h: PlaceHit) => {
    setPonto({ lat: h.lat, lon: h.lon });
    if (!nome) setNome(h.nome);
    if (!endereco && h.endereco) setEndereco(h.endereco);
    if (!subtipo) setSubtipo(h.tipo === "saude" ? (h.subtipo ?? "Unidade de saúde") : TIPO_LOCAL[h.tipo]);
    setLocais(null);
    setEnderecos(null);
  };
  const usarEndereco = (e: Endereco) => {
    setPonto({ lat: e.lat, lon: e.lon });
    if (!endereco) setEndereco(e.nome.split(",").slice(0, 3).join(",").trim());
    setLocais(null);
    setEnderecos(null);
  };
  const gps = () => {
    if (!navigator.geolocation) return setAviso("Este aparelho não informa a localização.");
    setAviso("Pegando a localização do aparelho…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPonto({ lat: Number(p.coords.latitude.toFixed(6)), lon: Number(p.coords.longitude.toFixed(6)) });
        setAviso(
          p.coords.accuracy > 100
            ? `Localização aproximada (cerca de ${Math.round(p.coords.accuracy)} m). Confira o pino no mapa.`
            : null,
        );
      },
      () => setAviso("Não foi possível usar a localização. Confira se o navegador tem permissão."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  return (
    <ActionForm action={salvarLocal} submit={place ? "Salvar" : "Cadastrar"} className="sr-form sr-place-form">
      <input type="hidden" name="org" value={orgId} />
      {place && <input type="hidden" name="id" value={place.id} />}
      <input type="hidden" name="lat" value={ponto?.lat ?? ""} />
      <input type="hidden" name="lon" value={ponto?.lon ?? ""} />

      <fieldset className="sr-plain sr-place-where">
        <legend>Onde fica</legend>
        <div className="sr-place-search">
          {municipios.length > 1 && (
            <select aria-label="Município" value={mun} onChange={(e) => setMun(Number(e.target.value))}>
              {municipios.map((x, i) => (
                <option key={`${x.nome}-${x.uf}`} value={i}>
                  {x.nome} ({x.uf})
                </option>
              ))}
            </select>
          )}
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                buscar();
              }
            }}
            placeholder="Nome de uma escola ou posto, ou um endereço"
            aria-label="Buscar o local pelo nome ou endereço"
          />
          <button type="button" className="sr-button sr-button-ghost" onClick={buscar} disabled={buscando}>
            {buscando ? "Buscando…" : "Buscar"}
          </button>
          <button type="button" className="sr-link-button" onClick={gps}>
            Estou no local
          </button>
        </div>
        {aviso && (
          <p className="sr-small sr-muted" role="status">
            {aviso}
          </p>
        )}
        {(locais || enderecos) && (
          <div className="sr-place-results">
            {locais && locais.length > 0 && (
              <>
                <p className="sr-place-results-head">Escolas e unidades de saúde</p>
                <ul>
                  {locais.map((h) => (
                    <li key={h.id}>
                      <button type="button" onClick={() => usarLocal(h)}>
                        <strong>{h.nome}</strong>
                        <span className="sr-small sr-muted">
                          {[h.tipo === "saude" ? (h.subtipo ?? "Saúde") : TIPO_LOCAL[h.tipo], h.endereco]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {enderecos && enderecos.length > 0 && (
              <>
                <p className="sr-place-results-head">Endereços</p>
                <ul>
                  {enderecos.map((e) => (
                    <li key={`${e.lat},${e.lon}`}>
                      <button type="button" onClick={() => usarEndereco(e)}>
                        <span>{e.nome}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {locais?.length === 0 && enderecos?.length === 0 && (
              <p className="sr-small sr-muted">Nada encontrado. Tente só o nome da rua, sem o número.</p>
            )}
          </div>
        )}
        {ponto ? (
          <>
            <PointMap value={ponto} onChange={setPonto} />
            <p className="sr-small sr-muted">Arraste o pino ou clique no mapa para ajustar.</p>
          </>
        ) : (
          <p className="sr-small sr-muted">
            Busque pelo nome de uma escola ou unidade de saúde (a localização vem junto), por um endereço, ou use
            &quot;Estou no local&quot; no celular.
          </p>
        )}
      </fieldset>

      <div className="sr-form-grid">
        <label>
          Nome
          <input
            name="nome"
            required
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Ginásio Municipal"
          />
        </label>
        <label>
          Tipo
          <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as PlaceKind)}>
            {TIPOS.map((t) => (
              <option key={t} value={t}>
                {TIPO_LOCAL[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>
            Capacidade <span className="sr-muted">(pessoas)</span>
          </span>
          <input name="capacidade" inputMode="numeric" defaultValue={place?.capacidade ?? undefined} />
        </label>
        <label>
          <span>
            Descrição <span className="sr-muted">(opcional)</span>
          </span>
          <input
            name="subtipo"
            value={subtipo}
            onChange={(e) => setSubtipo(e.target.value)}
            placeholder="Ex.: Igreja, Escola estadual"
          />
        </label>
        <label className="sr-place-endereco" htmlFor={`endereco-${id}`}>
          <span>
            Endereço <span className="sr-muted">(opcional)</span>
          </span>
          <input id={`endereco-${id}`} name="endereco" value={endereco} onChange={(e) => setEndereco(e.target.value)} />
        </label>
      </div>
    </ActionForm>
  );
}
