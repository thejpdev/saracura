/**
 * Proxy do domínio do Saracura na Cloudflare: repassa cada pedido ao site no Cloud Run (ORIGEM).
 * Preciso porque o Cloud Run só atende pelo endereço *.run.app e o plano grátis da Cloudflare não troca o Host.
 * Passa adiante o domínio original (X-Forwarded-Host), que o Next usa nos links de login e nas Server Actions,
 * e o IP de quem acessou. Arquivos de /_next/static têm nome com hash e ficam em cache na borda por um ano.
 *
 * Cache na borda (ver docs/cache.md): página pública vista por quem não está logado fica guardada alguns minutos
 * na Cloudflare. A visita seguinte (pessoa ou robô de busca) sai daqui, sem passar pelo Cloud Run nem pelo banco.
 * Área logada, login, formulários e quem tem sessão sempre vão direto ao site.
 */

// Páginas públicas: o worker recalcula o estado a cada 5 min, guardar mais que isso mostraria dado velho
const TTL_PAGINA = 300;
// Cópia de reserva: se o site falhar (banco fora do ar), a borda mostra a última página boa por até 24 h
const TTL_RESERVA = 86400;
// Arquivos que mudam só com deploy
const TTL_ARQUIVO = 3600;
// Teto para o que o site pedir com s-maxage (sitemap, busca de municípios)
const TTL_MAX = 86400;

const NUNCA = ["/painel", "/entrar", "/auth", "/sala", "/contato", "/status", "/api/status"];
const ARQUIVOS = ["/robots.txt", "/sitemap.xml", "/llms.txt", "/manifest.webmanifest", "/icon.svg", "/apple-icon.png",
  "/opengraph-image.png", "/favicon.ico"];

export default {
  async fetch(request, env, ctx) {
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

    const chave = chaveDeCache(request, recebido);
    if (!chave) return marcar(await fetch(pedido, { redirect: "manual" }), "BYPASS");

    const cache = caches.default;
    const guardada = await cache.match(chave);
    if (guardada) return marcar(guardada, "HIT");

    // cópia boa mais antiga, usada só quando o site falha (banco ou API do Supabase fora do ar)
    const chaveReserva = new Request(chave.url + (chave.url.includes("?") ? "&" : "?") + "__reserva=1", { method: "GET" });
    let resposta;
    try {
      resposta = await fetch(pedido, { redirect: "manual" });
    } catch {
      resposta = new Response("Site indisponível", { status: 502 });
    }

    const pagina = ehPagina(resposta);
    let corpo = null;
    if (pagina && resposta.status === 200) corpo = await resposta.text();
    if (resposta.status >= 500 || (corpo !== null && falhou(corpo))) {
      const reserva = await cache.match(chaveReserva);
      if (reserva) return marcar(reserva, "STALE");
      return marcar(corpo === null ? resposta : new Response(corpo, resposta), "BYPASS");
    }
    if (corpo !== null) resposta = new Response(corpo, resposta);

    const ttl = tempoNaBorda(recebido.pathname, resposta);
    if (ttl > 0) {
      ctx.waitUntil(cache.put(chave, paraGuardar(resposta, ttl)));
      if (pagina) ctx.waitUntil(cache.put(chaveReserva, paraGuardar(resposta, TTL_RESERVA)));
    }
    return marcar(resposta, ttl > 0 ? "MISS" : "BYPASS");
  },
};

function ehPagina(resposta) {
  const tipo = resposta.headers.get("Content-Type") ?? "";
  return tipo.startsWith("text/html") || tipo.startsWith("text/x-component");
}

/**
 * Página que saiu sem os dados: aviso de falha do próprio site (data-saracura-falha) ou erro de renderização
 * que o React manda dentro da página já iniciada (data-dgst no HTML, linha "E{" no RSC).
 */
function falhou(corpo) {
  return corpo.includes("data-saracura-falha") || corpo.includes("data-dgst=") || /(^|\n)[0-9a-f]+:E\{/.test(corpo);
}

/** Cópia para a borda: o navegador continua recebendo o Cache-Control do site; a borda guarda pelo próprio prazo. */
function paraGuardar(resposta, ttl) {
  const copia = new Response(resposta.clone().body, resposta);
  copia.headers.set("X-Saracura-Cache-Control", resposta.headers.get("Cache-Control") ?? "");
  copia.headers.set("Cache-Control", `public, max-age=${ttl}`);
  // a variante (HTML ou RSC) já está na chave; o Vary do Next não deixaria guardar
  copia.headers.delete("Vary");
  return copia;
}

/** Chave do cache ou null quando o pedido nunca vem da borda. */
function chaveDeCache(request, url) {
  if (request.method !== "GET") return null;
  if (NUNCA.some((p) => url.pathname === p || url.pathname.startsWith(p + "/"))) return null;
  // sessão do Supabase: o cabeçalho mostra "Meu painel" e a página pode ter dado do cliente
  const cookie = request.headers.get("Cookie") ?? "";
  if (/(^|;\s*)sb-[^=]*-auth-token/.test(cookie)) return null;
  // navegação interna do Next (RSC): a resposta depende do estado do navegador; só a pré-busca, que o Next
  // identifica pelo parâmetro _rsc, é igual para todos
  const rsc = request.headers.get("RSC") === "1";
  if (rsc && (!url.searchParams.has("_rsc") || !request.headers.has("Next-Router-Prefetch"))) return null;
  const chave = new URL(url);
  // parâmetros de campanha não mudam a página: sem eles, links compartilhados caem na mesma cópia
  for (const p of [...chave.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/.test(p)) chave.searchParams.delete(p);
  chave.searchParams.sort();
  if (rsc) {
    // o _rsc já resume estes cabeçalhos, mas não confiamos nele: um pedido com _rsc forjado não pode
    // gravar uma variante que outro navegador receba
    chave.searchParams.set("__variante", "rsc");
    for (const h of ["Next-Router-Prefetch", "Next-Router-Segment-Prefetch", "Next-Router-State-Tree", "Next-Url"]) {
      const v = request.headers.get(h);
      if (v !== null) chave.searchParams.set(`__${h.toLowerCase()}`, v);
    }
  }
  return new Request(chave.toString(), { method: "GET" });
}

/** Quanto tempo a resposta fica na borda (0 = não guarda). */
function tempoNaBorda(pathname, resposta) {
  if (resposta.status !== 200 || resposta.headers.has("Set-Cookie")) return 0;
  const tipo = resposta.headers.get("Content-Type") ?? "";
  // página aponta para os arquivos do deploy em que foi gerada: nunca mais que alguns minutos, mesmo se o
  // Next a considerar estática, para um deploy novo não deixar página velha pedindo arquivo que não existe mais
  if (tipo.startsWith("text/html") || tipo.startsWith("text/x-component")) {
    return pathname.startsWith("/api/") ? 0 : TTL_PAGINA;
  }
  const s = /s-maxage=(\d+)/.exec(resposta.headers.get("Cache-Control") ?? "");
  if (s) return Math.min(Number(s[1]), TTL_MAX);
  // API só fica na borda quando o site pede (s-maxage)
  if (pathname.startsWith("/api/")) return 0;
  return ARQUIVOS.includes(pathname) ? TTL_ARQUIVO : 0;
}

function marcar(resposta, estado) {
  const r = new Response(resposta.body, resposta);
  const original = r.headers.get("X-Saracura-Cache-Control");
  if (original !== null) {
    if (original) r.headers.set("Cache-Control", original);
    else r.headers.delete("Cache-Control");
    r.headers.delete("X-Saracura-Cache-Control");
  }
  r.headers.set("X-Saracura-Cache", estado);
  return r;
}
