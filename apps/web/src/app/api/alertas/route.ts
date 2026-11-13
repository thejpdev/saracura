import { connection } from "next/server";
import { publicClient } from "@/lib/supabase";

/*
 * Alertas no aparelho para quem segue um município (botão "Receber alertas" da página pública).
 *   GET    chave pública VAPID, que o navegador usa para se inscrever
 *   POST   { endpoint, p256dh, auth, ibge }  inscreve o aparelho no município
 *   DELETE { endpoint, ibge? }               cancela um município (ou todos, sem ibge)
 * O banco valida tudo de novo (migration 39). Nenhuma resposta vai para cache: a borda não guarda POST nem DELETE,
 * e o GET responde no-store.
 */

const IBGE = /^\d{7}$/;
const NO_STORE = { "Cache-Control": "no-store" };

type Corpo = { endpoint?: unknown; p256dh?: unknown; auth?: unknown; ibge?: unknown };

function texto(v: unknown, max: number): string | null {
  return typeof v === "string" && v.length > 0 && v.length <= max ? v : null;
}

async function lerCorpo(req: Request): Promise<Corpo | null> {
  const bruto = await req.text();
  if (bruto.length > 4000) return null;
  try {
    const j = JSON.parse(bruto);
    return j && typeof j === "object" ? (j as Corpo) : null;
  } catch {
    return null;
  }
}

function erro(mensagem: string, status = 400) {
  return Response.json({ erro: mensagem }, { status, headers: NO_STORE });
}

export async function GET() {
  await connection(); // a chave vem do ambiente na hora do pedido, não do build
  const chave = process.env.VAPID_PUBLIC_KEY?.trim();
  if (!chave) return erro("As notificações ainda não foram ligadas no servidor.", 503);
  return Response.json({ chave }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const c = await lerCorpo(req);
  const endpoint = texto(c?.endpoint, 1000);
  const p256dh = texto(c?.p256dh, 100);
  const auth = texto(c?.auth, 40);
  const ibge = texto(c?.ibge, 7);
  if (!endpoint || !p256dh || !auth || !ibge || !IBGE.test(ibge)) return erro("Pedido incompleto.");
  const db = publicClient();
  if (!db) return erro("Banco não configurado.", 503);
  const { data, error } = await db.rpc("push_inscrever", {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_ibge: ibge,
  });
  if (error) {
    if (error.code === "P0001") return erro(error.message);
    console.error("push_inscrever:", error.message);
    return erro("Não foi possível ativar agora. Tente de novo em alguns segundos.", 502);
  }
  return Response.json({ municipios: data }, { headers: NO_STORE });
}

export async function DELETE(req: Request) {
  const c = await lerCorpo(req);
  const endpoint = texto(c?.endpoint, 1000);
  const ibge = c?.ibge == null ? null : texto(c.ibge, 7);
  if (!endpoint || (ibge !== null && !IBGE.test(ibge))) return erro("Pedido incompleto.");
  const db = publicClient();
  if (!db) return erro("Banco não configurado.", 503);
  const { data, error } = await db.rpc("push_cancelar", { p_endpoint: endpoint, p_ibge: ibge });
  if (error) {
    console.error("push_cancelar:", error.message);
    return erro("Não foi possível cancelar agora. Tente de novo em alguns segundos.", 502);
  }
  return Response.json({ removidos: data }, { headers: NO_STORE });
}
