import { searchMunicipalities } from "@/lib/data";

/** Autocompletar da busca de municípios: GET /api/municipios?q=petro */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.slice(0, 60) ?? "";
  try {
    // nomes de município não mudam: a borda (proxy na Cloudflare) guarda 1 dia
    return Response.json(await searchMunicipalities(q), { headers: { "Cache-Control": "public, s-maxage=86400" } });
  } catch (e) {
    console.error(e);
    return Response.json([], { status: 502 });
  }
}
