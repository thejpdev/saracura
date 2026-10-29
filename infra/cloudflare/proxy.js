/**
 * Proxy do domínio do Saracura na Cloudflare: repassa cada pedido ao site no Cloud Run (ORIGEM).
 * Preciso porque o Cloud Run só atende pelo endereço *.run.app e o plano grátis da Cloudflare não troca o Host.
 * Passa adiante o domínio original (X-Forwarded-Host), que o Next usa nos links de login e nas Server Actions,
 * e o IP de quem acessou. Arquivos de /_next/static têm nome com hash e ficam em cache na borda por um ano.
 */
export default {
  async fetch(request, env) {
    const recebido = new URL(request.url);
    const destino = new URL(recebido.pathname + recebido.search, env.ORIGEM);
    const pedido = new Request(destino, request);
    pedido.headers.set("X-Forwarded-Host", recebido.host);
    pedido.headers.set("X-Forwarded-Proto", "https");
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) pedido.headers.set("X-Forwarded-For", ip);
    if (recebido.pathname.startsWith("/_next/static/")) {
      return fetch(pedido, { cf: { cacheEverything: true, cacheTtl: 31536000 } });
    }
    return fetch(pedido, { redirect: "manual" });
  },
};
