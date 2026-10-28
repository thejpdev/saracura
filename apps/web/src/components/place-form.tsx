"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ActionForm } from "@/components/action-form";
import { TIPO_LOCAL } from "@/components/place-list";
import { buscarLocais, salvarLocal } from "@/app/painel/actions";
import type { OrgPlaces, PlaceHit, PlaceKind } from "@/lib/types";

const TIPOS: PlaceKind[] = ["abrigo", "saude", "escola", "ativo_empresa", "outro"];
type Proprio = OrgPlaces["proprios"][number];
type Endereco = { nome: string; lat: number; lon: number };
type Escolhido = { lat: number; lon: number; rotulo: string };

/**
 * Busca de endereço no OpenStreetMap (Nominatim), feita pelo navegador de quem cadastra e só ao pedir (Enter ou
 * botão): a política de uso do serviço gratuito não permite autocompletar.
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

const tipoDe = (h: Pick<PlaceHit, "tipo" | "subtipo">) =>
  h.tipo === "saude" ? (h.subtipo ?? "Unidade de saúde") : TIPO_LOCAL[h.tipo];
// "Rua X, Bairro, Cidade, Estado, CEP, Brasil" -> "Rua X, Bairro"
const enderecoCurto = (s: string) => s.split(",").slice(0, 2).join(",").trim();

/**
 * Cadastro ou edição de um local da equipe. A localização vem de um local que já existe (escolas e unidades de
 * saúde, sugeridas enquanto se digita), de um endereço (OpenStreetMap) ou do GPS do celular.
 */
export function PlaceForm({
  orgId,
  municipios,
  place,
  empresa = false,
}: {
  orgId: string;
  municipios: { nome: string; uf: string }[];
  place?: Proprio;
  /** Cliente empresa: o tipo começa em "Ativo da empresa" */
  empresa?: boolean;
}) {
  const [nome, setNome] = useState(place?.nome ?? "");
  const [tipo, setTipo] = useState<PlaceKind>(place?.tipo ?? (empresa ? "ativo_empresa" : "abrigo"));
  const [subtipo, setSubtipo] = useState(place?.subtipo ?? "");
  const [endereco, setEndereco] = useState(place?.endereco ?? "");
  const [ponto, setPonto] = useState<Escolhido | null>(
    place ? { lat: place.lat, lon: place.lon, rotulo: place.endereco ?? "Localização salva" } : null,
  );
  const [mun, setMun] = useState(0);
  const [q, setQ] = useState("");
  const [locais, setLocais] = useState<PlaceHit[]>([]);
  const [enderecos, setEnderecos] = useState<Endereco[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [buscandoEndereco, startEndereco] = useTransition();
  const ultimaBusca = useRef(0);
  const m = municipios[mun] ?? municipios[0];
  const id = place?.id ?? "novo";

  // Sugestões dos nossos locais enquanto digita (banco próprio, sem limite de uso)
  useEffect(() => {
    const termo = q.trim();
    if (termo.length < 3) return;
    const n = ++ultimaBusca.current;
    const t = setTimeout(async () => {
      const r = await buscarLocais(orgId, termo);
      if (n === ultimaBusca.current) setLocais(r);
    }, 300);
    return () => clearTimeout(t);
  }, [q, orgId]);

  const digitar = (v: string) => {
    setQ(v);
    setEnderecos(null);
    if (v.trim().length < 3) setLocais([]);
  };

  const buscarEndereco = () => {
    const termo = q.trim();
    if (termo.length < 3 || !m) return;
    setAviso(null);
    startEndereco(async () => {
      try {
        setEnderecos(await geocodificar(termo, `${m.nome}, ${m.uf}`));
      } catch {
        setEnderecos([]);
        setAviso("A busca de endereço não respondeu agora. Tente de novo em alguns segundos.");
      }
    });
  };

  const escolher = (p: Escolhido) => {
    setPonto(p);
    setQ("");
    setLocais([]);
    setEnderecos(null);
    setAviso(null);
  };
  const usarLocal = (h: PlaceHit) => {
    escolher({ lat: h.lat, lon: h.lon, rotulo: `${h.nome} · ${tipoDe(h)}` });
    if (!nome) setNome(h.nome);
    if (!endereco && h.endereco) setEndereco(h.endereco);
    if (!subtipo) setSubtipo(tipoDe(h));
  };
  const usarEndereco = (e: Endereco) => {
    escolher({ lat: e.lat, lon: e.lon, rotulo: enderecoCurto(e.nome) });
    if (!endereco) setEndereco(enderecoCurto(e.nome));
  };
  const gps = () => {
    if (!navigator.geolocation) return setAviso("Este aparelho não informa a localização.");
    setAviso("Pegando a localização do aparelho…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const precisao = Math.round(p.coords.accuracy);
        escolher({
          lat: Number(p.coords.latitude.toFixed(6)),
          lon: Number(p.coords.longitude.toFixed(6)),
          rotulo: `Localização do aparelho (precisão de ${precisao} m)`,
        });
      },
      () => setAviso("Não foi possível usar a localização. Confira se o navegador tem permissão."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const temSugestao = locais.length > 0 || enderecos !== null;

  return (
    <ActionForm action={salvarLocal} submit={place ? "Salvar alterações" : "Cadastrar local"} className="sr-form sr-place-form">
      <input type="hidden" name="org" value={orgId} />
      {place && <input type="hidden" name="id" value={place.id} />}
      <input type="hidden" name="lat" value={ponto?.lat ?? ""} />
      <input type="hidden" name="lon" value={ponto?.lon ?? ""} />

      <div className="sr-place-where">
        <p className="sr-place-where-label">Onde fica</p>
        {ponto ? (
          <div className="sr-place-chosen">
            <span className="sr-place-chosen-pin" aria-hidden="true">
              ●
            </span>
            <span className="sr-place-chosen-text">{ponto.rotulo}</span>
            <a
              className="sr-small"
              href={`https://www.openstreetmap.org/?mlat=${ponto.lat}&mlon=${ponto.lon}#map=18/${ponto.lat}/${ponto.lon}`}
              target="_blank"
              rel="noreferrer"
            >
              Ver no mapa
            </a>
            <button type="button" className="sr-link-button" onClick={() => setPonto(null)}>
              Trocar
            </button>
          </div>
        ) : (
          <>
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
              <div className="sr-place-combo">
                <input
                  type="search"
                  value={q}
                  onChange={(e) => digitar(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      buscarEndereco();
                    }
                  }}
                  placeholder="Nome de uma escola, posto ou rua"
                  aria-label="Buscar o local pelo nome ou endereço"
                  autoComplete="off"
                />
                {(temSugestao || q.trim().length >= 3) && (
                  <div className="sr-place-results">
                    {locais.length > 0 && (
                      <>
                        <p className="sr-place-results-head">Escolas e unidades de saúde</p>
                        <ul>
                          {locais.map((h) => (
                            <li key={h.id}>
                              <button type="button" onClick={() => usarLocal(h)}>
                                <strong>{h.nome}</strong>
                                <span className="sr-small sr-muted">
                                  {[tipoDe(h), h.endereco].filter(Boolean).join(" · ")}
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
                    {enderecos?.length === 0 && (
                      <p className="sr-small sr-muted">Nenhum endereço encontrado. Tente só o nome da rua.</p>
                    )}
                    {enderecos === null && q.trim().length >= 3 && (
                      <button type="button" className="sr-place-geo" onClick={buscarEndereco} disabled={buscandoEndereco}>
                        {buscandoEndereco ? "Buscando endereço…" : `Buscar o endereço “${q.trim()}” ↵`}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <button type="button" className="sr-button sr-button-ghost sr-button-sm" onClick={gps}>
                Estou no local
              </button>
            </div>
          </>
        )}
        {aviso && (
          <p className="sr-small sr-muted" role="status">
            {aviso}
          </p>
        )}
      </div>

      <div className="sr-form-grid">
        <label>
          Nome
          <input
            name="nome"
            required
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder={tipo === "ativo_empresa" ? "Ex.: CD Petrópolis" : "Ex.: Ginásio Municipal"}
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
            placeholder={tipo === "ativo_empresa" ? "Ex.: Centro de distribuição, Loja, Subestação" : "Ex.: Igreja, Escola estadual"}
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
