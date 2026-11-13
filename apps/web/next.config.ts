import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * O .env fica na raiz do repositório (compartilhado com o worker), mas o Next só lê o da
 * própria pasta. Aqui lemos o da raiz e preenchemos só o que ainda não estiver definido:
 * variáveis do sistema e um apps/web/.env continuam tendo prioridade.
 */
function loadRootEnv() {
  let text: string;
  try {
    text = readFileSync(path.resolve(process.cwd(), "../../.env"), "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
loadRootEnv();

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Perfis de cache das leituras públicas (src/lib/data.ts). Ver docs/cache.md.
  cacheLife: {
    // O worker recalcula o estado a cada 5 min: ir ao banco mais vezes que isso só repete a mesma resposta.
    // Passado o prazo, a página sai com o dado anterior e o novo é buscado em segundo plano; até 6 h sem
    // conseguir (banco fora do ar), o site continua mostrando o último dado em vez de cair.
    coleta: { stale: 300, revalidate: 300, expire: 6 * 3600 },
    // "Acontecendo agora" (home e /api/eventos, que a home consulta de tempos em tempos)
    aovivo: { stale: 30, revalidate: 60, expire: 600 },
    // Previsão do INMET buscada na visita (municípios fora dos clientes): o INMET atualiza poucas vezes por dia
    previsao: { stale: 1800, revalidate: 3 * 3600, expire: 24 * 3600 },
  },
  partialPrefetching: true,
  // fotos das ocorrências sobem por Server Action; já chegam reduzidas (~300 KB), o limite cobre a foto original
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  poweredByHeader: false,
  // build enxuto para o contêiner do Cloud Run (apps/web/Dockerfile); a raiz do monorepo entra no rastreio dos pacotes
  output: "standalone",
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  // reforço do robots.txt: área logada, login e rotas internas nunca entram em índice de busca ou de IA
  async headers() {
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return ["/painel/:path*", "/painel", "/entrar/:path*", "/entrar", "/auth/:path*", "/api/:path*"].map((source) => ({
      source,
      headers: noindex,
    }));
  },
};

export default nextConfig;
