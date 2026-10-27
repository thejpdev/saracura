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
    domicilios?: number;
    por_tipologia?: { tipologia: string; areas: number; pessoas: number }[];
    por_nivel?: Partial<Record<AlertLevel, number>>;
    setorizacao_recente: string | null;
    setorizacao_antiga: string | null;
  };
  chuva: {
    max_1h?: number | null;
    max_24h: number | null;
    max_72h: number | null;
    estacoes?: number;
    estacoes_cadastradas?: number;
    medido_em?: string | null;
  };
  avisos_ativos: ActiveAlert[];
  sob_aviso: { areas: number; pessoas: number };
  /** Migration 11: nível combinado (aviso + chuva) e setores em atenção ou acima. */
  nivel?: AlertLevel;
  em_nivel?: { areas: number; pessoas: number };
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
  domicilios?: number | null;
  severidade_externa?: AlertLevel;
  chuva_1h?: number | null;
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

export type MunicipalityHit = {
  ibge: string;
  nome: string;
  uf: string;
  slug: string;
  populacao: number | null;
  tem_setor: boolean;
};

export type NationalOverview = {
  totais: {
    municipios: number;
    municipios_com_setor: number;
    setores: number;
    pessoas_em_setores: number;
    setores_em_nivel: number;
    pessoas_em_nivel: number;
    municipios_em_nivel: number;
    avisos_vigentes: number;
    municipios_sob_aviso: number;
    estacoes_com_dado: number;
  };
  avisos: (ActiveAlert & { municipios: number })[];
  ranking: {
    ibge: string;
    nome: string;
    uf: string;
    slug: string;
    nivel: AlertLevel;
    setores_em_nivel: number;
    pessoas_em_nivel: number;
    chuva_72h: number | null;
  }[];
  mais_chuva: {
    ibge: string;
    nome: string;
    uf: string;
    slug: string;
    nivel: AlertLevel;
    chuva_1h: number | null;
    chuva_24h: number | null;
    chuva_72h: number | null;
  }[];
  /** [slug, lon, lat, nível, pessoas em setores, "Nome (UF)" (migration 12)] */
  pontos: [string, number, number, AlertLevel, number, string?][];
  frescor: SourceFreshness[];
  gerado_em: string;
};

export type StationNow = {
  id: string;
  provedor: string;
  codigo: string;
  nome: string | null;
  chuva_1h: number | null;
  chuva_24h: number | null;
  chuva_72h: number | null;
  chuva_96h: number | null;
  medido_em: string | null;
  suspeita?: boolean;
  nivel: AlertLevel;
};

export type AreaRow = {
  id: string;
  tipologia: string | null;
  grau: RiskGrade;
  pessoas: number | null;
  domicilios: number | null;
  data_referencia: string | null;
  origem: "sgb" | "propria";
  nivel: AlertLevel;
  chuva_24h: number | null;
  chuva_72h: number | null;
};

export type RiskAreaDetail = {
  id: string;
  municipio: { ibge: string; nome: string; uf: string; slug: string };
  origem: "sgb" | "propria";
  tipologia: string | null;
  grau: RiskGrade;
  pessoas: number | null;
  domicilios: number | null;
  edificacoes: number | null;
  data_referencia: string | null;
  descricao: string | null;
  nivel: AlertLevel;
  nivel_chuva: AlertLevel;
  severidade_externa: AlertLevel;
  chuva: {
    chuva_1h: number | null;
    chuva_24h: number | null;
    chuva_72h: number | null;
    chuva_96h: number | null;
    estacoes: number;
    atualizado_em: string;
  } | null;
  geometry: { type: string; coordinates: unknown };
  bbox: [number, number, number, number];
  estacoes: {
    nome: string | null;
    provedor: string;
    distancia_km: number;
    chuva_1h: number | null;
    chuva_24h: number | null;
    chuva_72h: number | null;
    medido_em: string | null;
  }[];
  avisos: { id: string; provedor: string; evento: string | null; severidade: AlertLevel; fim: string | null }[];
};

export type SourceStatus = {
  fonte: string;
  nome: string;
  provedor: string;
  intervalo_s: number;
  ultima_coleta: string | null;
  ultimo_status: string | null;
  ultima_ok: string | null;
  dado_mais_recente: string | null;
  saude: SourceFreshness["saude"];
  coletas_24h: number;
  falhas_24h: number;
  latencia_ms: number | null;
};

export type MemberRole = "admin" | "coordenador" | "tecnico" | "leitura";

/** Retorno de my_orgs (migration 14). */
export type MyOrg = { id: string; nome: string; kind: string; slug: string; role: MemberRole; municipios: number };

/** Retorno de org_overview (migration 14). */
export type OrgOverview = {
  org: { id: string; nome: string; kind: string; slug: string };
  municipios: {
    ibge: string;
    nome: string;
    uf: string;
    slug: string;
    populacao: number | null;
    nivel: AlertLevel;
    setores: number;
    setores_em_nivel: number;
    pessoas: number;
    pessoas_em_nivel: number;
    chuva_24h: number | null;
    chuva_72h: number | null;
    estacoes: number;
    avisos: number;
  }[];
  membros: number;
  gerado_em: string;
};

/** Retorno de org_members (migration 14). */
export type OrgMember = {
  user_id: string;
  email: string;
  role: MemberRole;
  desde: string;
  ultimo_acesso: string | null;
  pendente: boolean;
};

/** Retorno de national_breakdown (migration 14). */
export type NationalBreakdown = {
  por_uf: {
    uf: string;
    nivel: AlertLevel;
    municipios_com_setor: number;
    municipios_em_nivel: number;
    setores: number;
    pessoas: number;
    pessoas_em_nivel: number;
    populacao: number | null;
  }[];
  por_tipologia: { tipologia: string; setores: number; pessoas: number; setores_em_nivel: number; pessoas_em_nivel: number }[];
  cobertura: {
    estacoes: number;
    estacoes_com_dado_3h: number;
    estacoes_em_verificacao: number;
    setores: number;
    setores_com_estacao: number;
    populacao_brasil: number | null;
  };
  gerado_em: string;
};

/** Retorno de uf_overview (migration 14). */
export type UfOverview = {
  uf: string;
  totais: {
    municipios: number;
    populacao: number | null;
    municipios_com_setor: number;
    municipios_em_nivel: number;
    setores: number;
    pessoas: number;
    setores_em_nivel: number;
    pessoas_em_nivel: number;
    avisos: number;
    severidade: AlertLevel;
  };
  municipios: {
    ibge: string;
    nome: string;
    slug: string;
    populacao: number | null;
    nivel: AlertLevel;
    setores: number;
    setores_em_nivel: number;
    pessoas: number;
    pessoas_em_nivel: number;
    chuva_24h: number | null;
    chuva_72h: number | null;
  }[];
  gerado_em: string;
};

/** Item do "Acontecendo agora" (recent_events, migration 15). */
export type PublicEvent = {
  id: number;
  tipo: "nivel_subiu" | "nivel_subiu_grupo" | "nivel_normalizou" | "aviso_novo" | "chuva_extrema";
  nivel: AlertLevel;
  titulo: string;
  resumo: string | null;
  uf: string | null;
  slug: string | null;
  detalhe: { municipios?: { slug: string; nome: string }[] | number; ufs?: string[] };
  em: string;
};
