import { getRecentEvents } from "@/lib/data";

/** Feed "Acontecendo agora" para a atualização ao vivo da home: GET /api/eventos?limite=8&uf=ba */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const limite = Math.min(Math.max(Number(params.get("limite")) || 8, 1), 100);
  const uf = params.get("uf")?.slice(0, 2) || null;
  return Response.json(await getRecentEvents(limite, uf));
}
