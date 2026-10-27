import type { AlertLevel, RiskGrade } from "@saracura/core";

export type Municipality = { ibge_code: string; nome: string; uf: string; slug: string; populacao_2022: number | null };

export type SourceFreshness = {
  fonte: string;
  provedor: string;
  dado_mais_recente: string | null;
  saude: "ok" | "atrasada" | "sem_dados" | "desativada";
};

export type ActiveAlert = {
  id: string;
  provedor: string;
  evento: string | null;
  severidade: AlertLevel;
  inicio: string;
  fim: string | null;
};

/** Retorno da RPC municipality_snapshot (migration 5). */
export type Snapshot = {
  municipio: { ibge: string; nome: string; uf: string; slug: string; populacao: number | null } | null;
  areas: {
    total: number;
    por_grau: Partial<Record<RiskGrade, number>>;
    pessoas: number;
    setorizacao_recente: string | null;
    setorizacao_antiga: string | null;
  };
  chuva: { max_24h: number | null; max_72h: number | null };
  avisos_ativos: ActiveAlert[];
  sob_aviso: { areas: number; pessoas: number };
  frescor: SourceFreshness[];
  gerado_em: string;
};

export type AreaProps = {
  grau: RiskGrade;
  tipologia: string | null;
  pessoas: number | null;
  origem: "sgb" | "propria";
  data_referencia: string | null;
  nivel: AlertLevel;
  chuva_24h: number | null;
  chuva_72h: number | null;
  atualizado_em: string | null;
};

/** Retorno da RPC risk_area_features (migration 10). */
export type AreaCollection = {
  type: "FeatureCollection";
  bbox: [number, number, number, number] | null;
  features: { type: "Feature"; id: string; geometry: { type: string; coordinates: unknown }; properties: AreaProps }[];
};

export type RecentAlert = ActiveAlert & { received_at: string; descricao: string | null };
