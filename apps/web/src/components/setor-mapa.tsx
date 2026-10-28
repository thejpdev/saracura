"use client";

import { useMemo, useRef, useState } from "react";
import { PlaceList, TIPO_LOCAL, contagemLocais, ondeNoSetor } from "@/components/place-list";
import { RiskMap, type MapPlace } from "@/components/risk-map";
import type { AreaCollection, AreaPlace } from "@/lib/types";

/** Mapa do setor com os locais como pinos; clicar num local da lista leva ao pino (e o pino destaca o local). */
export function SetorMapa({ areas, locais }: { areas: AreaCollection; locais: AreaPlace[] }) {
  const [foco, setFoco] = useState<string | null>(null);
  const mapa = useRef<HTMLElement>(null);
  const pinos = useMemo<MapPlace[]>(
    () =>
      locais
        .filter((p) => p.lat != null && p.lon != null)
        .map((p) => ({
          id: p.id,
          nome: p.nome,
          detalhe: [p.tipo === "saude" ? (p.subtipo ?? "Saúde") : TIPO_LOCAL[p.tipo], ondeNoSetor(p)].join(" · "),
          lat: p.lat!,
          lon: p.lon!,
        })),
    [locais],
  );

  const irPara = (id: string) => {
    setFoco(id);
    const el = mapa.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      <section ref={mapa} className="sr-card sr-map-card" aria-label="Mapa do setor">
        <div className="sr-map-sm">
          <RiskMap
            areas={areas}
            linkToArea={false}
            label="Mapa do setor de risco"
            places={pinos}
            placeFocusId={foco}
            onSelectPlace={setFoco}
          />
        </div>
      </section>

      {locais.length > 0 && (
        <section className="sr-card" aria-labelledby="locais">
          <h2 id="locais">Locais no setor</h2>
          <p className="sr-muted sr-small">
            {contagemLocais(locais)} dentro do setor ou a até 100 m dele. Clique num local para vê-lo no mapa.
          </p>
          <PlaceList locais={locais} selectedId={foco} onSelect={irPara} />
          <p className="sr-small sr-muted">
            Unidades de saúde do CNES (Ministério da Saúde) e escolas do cadastro de endereços do Censo 2022 (IBGE).
            A posição vem dessas bases e pode ter erro de alguns metros.
          </p>
        </section>
      )}
    </>
  );
}
