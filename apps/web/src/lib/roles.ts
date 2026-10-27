import type { MemberRole } from "./types";

export const ROLE_LABEL: Record<MemberRole, string> = {
  admin: "Administrador",
  coordenador: "Coordenador",
  tecnico: "Técnico",
  leitura: "Somente leitura",
};

export const ROLE_HINT: Record<MemberRole, string> = {
  admin: "Faz tudo, inclusive convidar e remover pessoas.",
  coordenador: "Ajusta alertas, plano de contingência e ocorrências.",
  tecnico: "Registra ações e fotos de campo nas ocorrências.",
  leitura: "Só acompanha o painel.",
};

export const ORG_KIND_LABEL: Record<string, string> = {
  prefeitura: "Prefeitura",
  consorcio: "Consórcio",
  estado: "Estado",
  empresa: "Empresa",
};
