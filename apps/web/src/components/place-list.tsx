import Link from "next/link";
import { LevelBadge } from "@/components/level-badge";
import type { AreaPlace, OrgPlaces, PlaceAtRisk, PlaceKind } from "@/lib/types";

export const TIPO_LOCAL: Record<PlaceKind, string> = {
  abrigo: "Abrigo",
  saude: "Saúde",
  escola: "Escola",
  ponte: "Ponte",
  ativo_empresa: "Ativo da empresa",
  outro: "Outro",
};
const PLURAL: Partial<Record<PlaceKind, [string, string]>> = {
  abrigo: ["abrigo", "abrigos"],
  saude: ["unidade de saúde", "unidades de saúde"],
  escola: ["escola", "escolas"],
};

/** "3 escolas e 1 unidade de saúde" */
export function contagemLocais(locais: { tipo: PlaceKind }[]): string {
  const n = new Map<PlaceKind, number>();
  for (const l of locais) n.set(l.tipo, (n.get(l.tipo) ?? 0) + 1);
  const partes = [...n].map(([t, k]) => `${k} ${PLURAL[t]?.[k === 1 ? 0 : 1] ?? (k === 1 ? "outro local" : "outros locais")}`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : (partes[0] ?? "");
}

function Tipo({ p }: { p: { tipo: PlaceKind; subtipo: string | null } }) {
  return (
    <span className={`sr-place-kind is-${p.tipo}`}>
      {p.tipo === "saude" ? (p.subtipo ?? "Saúde") : [TIPO_LOCAL[p.tipo], p.subtipo].filter(Boolean).join(" · ")}
    </span>
  );
}

export const ondeNoSetor = (p: AreaPlace) =>
  [p.endereco, p.dentro ? "dentro do setor" : "a menos de 100 m do setor"].filter(Boolean).join(" · ");

/** "No setor de inundação" / "Perto do setor de deslizamento" / "Fora dos setores mapeados" */
export const ondeEsta = (p: Pick<OrgPlaces["proprios"][number], "setor">) =>
  p.setor
    ? `${p.setor.dentro ? "No" : "Perto do"} setor de ${(p.setor.tipologia ?? "risco").toLowerCase()}`
    : "Fora dos setores mapeados";

/**
 * Locais de um setor (página do setor): tipo, nome, endereço e se fica dentro ou na borda. Com onSelect, o nome
 * vira botão que leva ao pino no mapa.
 */
export function PlaceList({
  locais,
  selectedId,
  onSelect,
}: {
  locais: AreaPlace[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <ul className="sr-places">
      {locais.map((p) => (
        <li key={p.id} aria-current={selectedId === p.id ? "true" : undefined}>
          <Tipo p={p} />
          <div>
            <p className="sr-place-name">
              {onSelect && p.lat != null ? (
                <button type="button" className="sr-link-button" onClick={() => onSelect(p.id)}>
                  {p.nome}
                </button>
              ) : (
                p.nome
              )}
            </p>
            <p className="sr-small sr-muted">{ondeNoSetor(p)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Locais em setores em atenção ou acima (sala de situação), do nível mais alto para o mais baixo. */
export function PlacesAtRisk({ locais, max = 8 }: { locais: PlaceAtRisk[]; max?: number }) {
  return (
    <>
      <ul className="sr-places is-compact">
        {locais.slice(0, max).map((p) => (
          <li key={p.id}>
            <Tipo p={p} />
            <div>
              <p className="sr-place-name">
                <Link href={`/setor/${p.area_id}`}>{p.nome}</Link>
              </p>
              <p className="sr-small sr-muted">
                {p.proprio ? "cadastrado pela equipe · " : ""}
                {p.dentro ? "dentro do setor" : "na borda do setor"}
              </p>
            </div>
            <LevelBadge level={p.nivel} />
          </li>
        ))}
      </ul>
      {locais.length > max && <p className="sr-small sr-muted">E mais {locais.length - max} locais.</p>}
    </>
  );
}
