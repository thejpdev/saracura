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

/** Saúde da coleta como um todo (migration 31): o que a página /status e o monitor externo leem. */
export type SystemStatus = {
  ok: boolean;
  situacao: "ok" | "fonte_atrasada" | "coleta_atrasada" | "banco_cheio" | "worker_parado";
  agora: string;
  worker_batida: string | null;
  worker_desde: string | null;
  ultima_coleta_ok: string | null;
  minutos_sem_coleta: number | null;
  limite_minutos: number;
  fontes: number;
  fontes_em_dia: number;
  fontes_atrasadas: string[];
  /** migration 33: tamanho do banco e o limite do plano */
  banco_mb?: number;
  banco_limite_mb?: number;
};

export type MemberRole = "admin" | "coordenador" | "tecnico" | "leitura";

/** Retorno de my_orgs (migration 14). */
export type MyOrg = { id: string; nome: string; kind: string; slug: string; role: MemberRole; municipios: number };

/** Retorno de org_overview (migration 14). */
export type OrgOverview = {
  org: {
    id: string;
    nome: string;
    kind: string;
    slug: string;
    usar_aviso_oficial?: boolean;
    ocorrencia_auto?: AlertLevel | null;
  };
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
  ocorrencias?: {
    id: string;
    titulo: string;
    nivel: AlertLevel;
    status: IncidentStatus;
    aberta_em: string;
    municipio: string;
    pendentes: number;
  }[];
  eventos?: OrgEvent[];
  contatos?: number;
  plano?: number;
  alertas_personalizados?: boolean;
  membros: number;
  gerado_em: string;
};

export type IncidentStatus = "aberta" | "monitorando" | "encerrada";

/** Evento do cliente (org_events, migration 16). */
export type OrgEvent = {
  id: number;
  tipo: "nivel_subiu" | "nivel_desceu" | "ocorrencia_aberta" | "ocorrencia_encerrada" | "rio_subiu" | "rio_desceu";
  nivel: AlertLevel;
  nivel_anterior: AlertLevel | null;
  titulo: string;
  resumo: string | null;
  incident_id: string | null;
  em: string;
  slug: string | null;
};

export type ThresholdLevel = Exclude<AlertLevel, "normal">;
export type Threshold = {
  perfil: "padrao" | "muito_alto";
  nivel: ThresholdLevel;
  chuva_1h: number | null;
  chuva_24h: number | null;
  chuva_72h: number | null;
};

/** Retorno de org_alert_settings. */
export type AlertSettings = {
  pode_editar: boolean;
  usar_aviso_oficial: boolean;
  ocorrencia_auto: ThresholdLevel | null;
  personalizado: boolean;
  limiares: Threshold[];
  referencia: Omit<Threshold, "perfil">[];
  setores: { padrao: number; muito_alto: number };
  agora: Partial<Record<AlertLevel, number>> | null;
};

/** Retorno de org_contacts. */
export type OrgContacts = {
  pode_editar: boolean;
  contatos: {
    id: string;
    nome: string;
    papel: string | null;
    email: string | null;
    niveis: ThresholdLevel[];
    ativo: boolean;
  }[];
  equipe_sem_contato: string[];
  enviados: {
    id: string;
    destino: string;
    assunto: string | null;
    status: "pendente" | "enviado" | "falhou";
    erro: string | null;
    criado_em: string;
    enviado_em: string | null;
  }[];
};

/** Retorno de org_plan. */
export type OrgPlan = {
  pode_editar: boolean;
  niveis: {
    nivel: ThresholdLevel;
    itens: { id: string; texto: string }[];
    atualizado_em: string | null;
  }[];
};

/** Retorno de org_incidents. */
export type OrgIncidents = {
  pode_abrir: boolean;
  municipios: { ibge: string; nome: string; uf: string }[];
  ocorrencias: {
    id: string;
    titulo: string;
    status: IncidentStatus;
    nivel: AlertLevel;
    municipio: string;
    uf: string;
    aberta_em: string;
    encerrada_em: string | null;
    automatica: boolean;
    acoes: number;
    pendentes: number;
  }[];
};

/** Retorno de incident_detail. */
export type IncidentDetail = {
  id: string;
  org_id: string;
  titulo: string;
  status: IncidentStatus;
  nivel: AlertLevel;
  resumo: string | null;
  aberta_em: string;
  encerrada_em: string | null;
  automatica: boolean;
  aberta_por: string | null;
  municipio: { nome: string; uf: string; slug: string };
  pode_editar: boolean;
  pode_marcar: boolean;
  setores: { total: number; pessoas: number };
  acoes: {
    id: string;
    texto: string;
    status: "pendente" | "feito" | "nao_aplica";
    nivel: ThresholdLevel;
    feito_em: string | null;
    feito_por: string | null;
    nota: string | null;
  }[];
  eventos: {
    id: number;
    tipo: string;
    descricao: string;
    em: string;
    autor: string | null;
    /** Id da foto, nos eventos "foto" e "foto_removida" (migration 18). */
    foto?: string | null;
  }[];
  /** Fotos da ocorrência (migration 18; ausente antes dela). */
  fotos?: IncidentPhoto[];
  /** Resumos da situação escritos por IA, o mais novo primeiro (migration 34; ausente antes dela). */
  resumos_ia?: IncidentAiSummary[];
};

export type IncidentAiSummary = {
  nivel: AlertLevel;
  resumo: string;
  passos: string[];
  modelo: string | null;
  gerado_em: string;
};

export type IncidentPhoto = {
  id: string;
  path: string;
  legenda: string | null;
  /** Ação do checklist a que a foto pertence. */
  acao: string | null;
  em: string;
  autor: string | null;
  pode_apagar: boolean;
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

/** Ponto de um gráfico de chuva (rain_history, migration 17). "t" é a hora (ISO) ou o dia (AAAA-MM-DD). */
export type RainPoint = { t: string; mm: number | null; horas?: number };

/** Retorno de rain_history: série de um setor (média ponderada das estações) ou de um município (a estação mais chuvosa). */
export type RainHistory = {
  base: "setor" | "estacao";
  de: string;
  ate: string;
  resolucao: "hora" | "dia";
  pontos: RainPoint[];
  estacoes_usadas?: number;
  estacoes?: { nome: string | null; provedor: string; distancia_km: number; peso: number; horas: RainPoint[] }[];
  estacoes_municipio?: number;
  estacao?: { id: string; nome: string | null; codigo: string; provedor: string } | null;
};

/** Retorno de sources_runs_24h: por fonte, uma entrada por hora com coletas certas e com falha. */
export type SourceRuns24h = Record<string, { t: string; ok: number; erro: number }[]>;

/** Retorno de river_levels: uma entrada por estação com nível de rio no município. */
export type RiverStation = {
  id: string;
  codigo: string;
  nome: string | null;
  provedor: string;
  /** Posição da estação, só quando exata (migration 24). */
  lat?: number | null;
  lon?: number | null;
  medido_em: string;
  nivel_cm: number;
  var_6h: number | null;
  var_24h: number | null;
  /** Só com o cliente: cotas da régua definidas pela equipe (cm). */
  cotas: RiverStages | null;
  nivel: AlertLevel | null;
  pontos: { t: string; cm: number | null }[];
};
export type RiverStages = { atencao: number | null; alerta: number | null; alerta_maximo: number | null };

/** Retorno de org_river_stages: estações de rio dos municípios do cliente, com as cotas salvas. */
export type OrgRiverStage = RiverStages & {
  id: string;
  codigo: string;
  nome: string | null;
  municipio: string;
  uf: string;
  nivel_cm: number | null;
  max_30d: number | null;
};

/**
 * Retorno de municipality_forecast: previsão do INMET de hoje em diante, com os mm do ECMWF (migration 28) em
 * cada período e nas próximas 24 e 72 horas. mm é nulo sem rodada recente ou além do fim da previsão.
 */
export type Forecast = {
  coletado_em: string | null;
  periodos: ForecastPeriod[];
  mm?: { rodada: string; h24: number | null; h72: number | null } | null;
};
export type ForecastPeriod = {
  dia: string;
  periodo: "manha" | "tarde" | "noite" | "dia";
  resumo: string | null;
  chuva: "sem" | "possivel" | "chuva" | "forte";
  temp_min: number | null;
  temp_max: number | null;
  umidade_min: number | null;
  umidade_max: number | null;
  vento: string | null;
  mm?: number | null;
};

/** Locais monitorados (migration 21): escolas e saúde públicas, abrigos e outros da equipe. */
export type PlaceKind = "abrigo" | "saude" | "escola" | "ponte" | "ativo_empresa" | "outro";
/** Retorno de area_places: locais dentro do setor ou a até 100 m dele. */
export type AreaPlace = {
  id: string;
  tipo: PlaceKind;
  subtipo: string | null;
  nome: string;
  endereco: string | null;
  capacidade: number | null;
  origem: string;
  proprio: boolean;
  dentro: boolean;
  /** Posição (migration 22; antes dela vem sem) */
  lat?: number;
  lon?: number;
};
/** Retorno de search_places: escolas e unidades de saúde dos municípios do cliente, por nome. */
export type PlaceHit = Pick<AreaPlace, "id" | "tipo" | "subtipo" | "nome" | "endereco"> & {
  municipio: string;
  uf: string;
  lat: number;
  lon: number;
};
/** Retorno de org_places_at_risk: locais em setores em atenção ou acima para o cliente. */
export type PlaceAtRisk = Pick<AreaPlace, "id" | "tipo" | "subtipo" | "nome" | "proprio" | "dentro"> & {
  area_id: string;
  nivel: AlertLevel;
};
/** Retorno de org_places: tela Locais do painel. */
export type OrgPlaces = {
  pode_editar: boolean;
  /** Cliente do tipo empresa: a tela fala de ativos e aceita município novo */
  empresa: boolean;
  proprios: (Omit<AreaPlace, "origem" | "proprio" | "dentro"> & {
    ibge: string;
    municipio: string;
    uf: string;
    lat: number;
    lon: number;
    /** Distância em que o local conta para um setor: 500 m para ativo de empresa, 100 m para os outros */
    raio_m: number;
    /** Setor mais preocupante por perto (dentro ou até raio_m), com o nível de agora para o cliente */
    setor: {
      id: string;
      tipologia: string | null;
      grau: RiskGrade;
      dentro: boolean;
      distancia_m: number;
      nivel: AlertLevel;
      chuva_24h: number | null;
    } | null;
  })[];
  publicos: { municipio: string; uf: string; escolas: number; saude: number; atualizado_em: string | null }[];
};

/** Histórico de desastres de um município (Atlas Digital de Desastres no Brasil, MIDR) */
export type DisasterHistory = {
  total: number;
  atualizado_em: string | null;
  desde?: number;
  ate?: number;
  reconhecidos?: number;
  mortos?: number;
  desabrigados?: number;
  desalojados?: number;
  afetados?: number;
  moradias?: number;
  prejuizos?: number;
  por_tipo?: { tipo: string; n: number; mortos: number }[];
  /** Registros de enxurrada, chuva intensa, inundação, alagamento e deslizamento por mês (jan a dez) */
  por_mes?: number[];
  por_ano?: { ano: number; n: number }[];
  eventos?: {
    protocolo: string;
    data: string;
    tipo: string | null;
    grupo: string | null;
    status: string | null;
    mortos: number;
    desabrigados: number;
    desalojados: number;
    afetados: number;
    moradias: number;
    prejuizos: number;
  }[];
};

/** Abrigo publicado no Kit 72 h (migration 38) */
export type KitShelter = {
  id: string;
  nome: string;
  endereco: string | null;
  capacidade: number | null;
  lat: number;
  lon: number;
};
/** Abrigos do cliente num município, com a marca do kit (org_kit) */
export type OrgKit = {
  pode_editar: boolean;
  abrigos: { id: string; nome: string; endereco: string | null; capacidade: number | null; no_kit: boolean }[];
};
/** Uma linha do índice ONI: mês central do trimestre e anomalia em °C */
export type EnsoRow = { ano: number; mes: number; anomalia: number; atualizado_em: string };

/** Aparelho da pessoa com notificações do painel (push_equipe_minhas, migration 39). `chave`: SHA-256 do endereço. */
export type AparelhoPush = {
  id: string;
  aparelho: string | null;
  tipos: string[];
  nivel_min: "atencao" | "alerta" | "alerta_maximo";
  criado_em: string;
  enviado_em: string | null;
  chave: string;
};

/** Moradores que seguem os alertas de cada município do cliente (org_push_inscritos, migration 39). */
export type InscritosMunicipio = { ibge: string; nome: string; uf: string; slug: string; inscritos: number };
