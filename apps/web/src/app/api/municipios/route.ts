import { searchMunicipalities } from "@/lib/data";

/** Autocompletar da busca de municípios: GET /api/municipios?q=petro */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.slice(0, 60) ?? "";
  try {
    return Response.json(await searchMunicipalities(q));
  } catch (e) {
    console.error(e);
    return Response.json([], { status: 502 });
  }
}
