import type { ThresholdLevel } from "./types";

/** Sugestão inicial do plano de contingência. Cada Defesa Civil ajusta ao próprio plano. */
export const PLANO_MODELO: Record<ThresholdLevel, string[]> = {
  atencao: [
    "Avisar a equipe de plantão e conferir rádios e telefones",
    "Acompanhar a chuva e os avisos a cada hora",
    "Conferir se os abrigos estão prontos para abrir",
    "Avisar os líderes comunitários e o NUPDEC dos setores de risco muito alto",
  ],
  alerta: [
    "Reunir a coordenação e o gabinete de crise",
    "Mandar equipes para vistoria nos setores em alerta",
    "Avisar os moradores dos setores em alerta (NUPDEC, carro de som, rádio local)",
    "Abrir os abrigos e avisar a Assistência Social",
    "Avaliar o pedido de envio do Defesa Civil Alerta para a população",
  ],
  alerta_maximo: [
    "Acionar as sirenes e começar a retirada dos moradores dos setores em alerta máximo",
    "Abrir todos os abrigos e organizar o transporte",
    "Acionar Bombeiros, SAMU, Polícia e concessionárias",
    "Interditar as vias em risco",
    "Registrar danos e fotos para o pedido de reconhecimento no S2iD",
  ],
};
