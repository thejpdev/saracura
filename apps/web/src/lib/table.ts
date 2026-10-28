import { cloneElement, isValidElement, type ReactNode } from "react";
import { LEVEL_META, type AlertLevel } from "@saracura/core";
import type { Filtro } from "@/components/data-table";

/** Valor de ordenação do nível (maior é mais grave). */
export const NIVEL_ORDEM: Record<AlertLevel, number> = { normal: 0, atencao: 1, alerta: 2, alerta_maximo: 3 };

/** Filtro por nível, para as tabelas de municípios, estados e setores (a linha leva tags.nivel). */
export const FILTRO_NIVEL: Filtro = {
  id: "nivel",
  label: "Todos os níveis",
  opcoes: (["alerta_maximo", "alerta", "atencao", "normal"] as const).map((l) => ({
    value: l,
    label: LEVEL_META[l].label,
  })),
};

/** Células de uma linha do DataTable, com key em cada elemento (a lista vem do servidor). */
export const celulas = (...xs: ReactNode[]): ReactNode[] =>
  xs.map((x, i) => (isValidElement(x) ? cloneElement(x, { key: i }) : x));
