import { getSystemStatus } from "@/lib/data";

/**
 * Para o monitor externo (UptimeRobot, Better Stack...): GET /api/status responde 200 com a coleta em dia e
 * 503 quando o worker parou ou nenhuma fonte de tempo real foi coletada nos últimos 30 min. O corpo diz o motivo.
 */
export async function GET() {
  const status = await getSystemStatus();
  if (!status) return Response.json({ ok: false, situacao: "sem_banco" }, { status: 503 });
  return Response.json(status, { status: status.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
