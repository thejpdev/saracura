import type { IncidentStatus } from "./types";

export const STATUS_LABEL: Record<IncidentStatus, string> = {
  aberta: "Aberta",
  monitorando: "Monitorando",
  encerrada: "Encerrada",
};
