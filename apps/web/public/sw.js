/*
 * Service worker do Saracura: app instalável, tela "sem conexão" e notificações push.
 *
 * Regra principal: dado de risco nunca sai do cache do aparelho. Páginas, avisos, chuva e API vêm sempre da rede
 * (que já passa pelo cache da Cloudflare e do Next, sem consulta nova ao banco). O aparelho guarda só:
 *  · arquivos fixos do site (/_next/static, que têm nome com hash e não mudam, e os ícones);
 *  · a tela /offline, baixada na instalação;
 *  · as páginas do Kit 72 horas que a pessoa abriu (checklist e abrigos), para consultar sem internet.
 * Sem rede, a navegação cai no kit guardado daquele município ou na tela "sem conexão".
 *
 * Em desenvolvimento (registrado como /sw.js?dev=1) não guarda nada: só recebe as notificações.
 * Ao mudar a lógica deste arquivo, suba VERSAO: o navegador instala a versão nova e apaga os caches antigos.
 */
const VERSAO = 1;
const DEV = new URL(self.location.href).searchParams.has("dev");
const ESTATICO = `sr-estatico-v${VERSAO}`;
const KIT = "sr-kit";
const OFFLINE = "/offline";
const ICONES = ["/icone-192.png", "/icone-512.png", "/icone-maskable-512.png", "/badge-96.png", "/icon.svg", "/favicon.ico"];
const MAX_ESTATICO = 250;
const PAGINA_KIT = /^\/[a-z0-9-]+\/kit\/?$/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      if (!DEV) {
        const cache = await caches.open(ESTATICO);
        await cache.addAll(ICONES).catch(() => {});
        try {
          const resp = await fetch(OFFLINE, { cache: "no-store" });
          if (resp.ok) {
            const html = await resp.clone().text();
            await cache.put(OFFLINE, resp);
            // CSS, JS e fontes que a tela offline usa, para ela abrir com o visual e os botões funcionando
            const arquivos = [...new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) ?? [])];
            await Promise.all(arquivos.map((u) => cache.add(u).catch(() => {})));
          }
        } catch {
          // sem rede na instalação: a próxima versão tenta de novo
        }
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const nomes = await caches.keys();
      await Promise.all(
        nomes.filter((n) => n.startsWith("sr-estatico-") && (DEV || n !== ESTATICO)).map((n) => caches.delete(n)),
      );
      if (DEV) await caches.delete(KIT);
      // a página pedida segue para a rede enquanto o service worker acorda (sem atraso na navegação)
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

/** Mantém o cache de arquivos fixos com tamanho limitado (os mais antigos saem primeiro). */
async function aparar(cache) {
  const chaves = await cache.keys();
  const sobra = chaves.length - MAX_ESTATICO;
  for (let i = 0; i < sobra; i++) {
    if (new URL(chaves[i].url).pathname !== OFFLINE) await cache.delete(chaves[i]);
  }
}

async function arquivoFixo(event) {
  const cache = await caches.open(ESTATICO);
  const guardado = await cache.match(event.request);
  if (guardado) return guardado;
  const resp = await fetch(event.request);
  if (resp.ok && resp.type === "basic") {
    event.waitUntil(cache.put(event.request, resp.clone()).then(() => aparar(cache)));
  }
  return resp;
}

async function navegar(event, caminho) {
  const kit = PAGINA_KIT.test(caminho);
  try {
    const resp = (await event.preloadResponse) || (await fetch(event.request));
    // kit aberto com sucesso: guarda a cópia mais recente para usar sem internet
    if (kit && resp.ok && !resp.redirected && resp.type === "basic") {
      const copia = resp.clone();
      event.waitUntil(caches.open(KIT).then((c) => c.put(caminho.replace(/\/$/, ""), copia)));
    }
    return resp;
  } catch {
    if (kit) {
      const guardado = await caches.match(caminho.replace(/\/$/, ""), { cacheName: KIT });
      if (guardado) return guardado;
    }
    const offline = await caches.match(OFFLINE, { cacheName: ESTATICO });
    return offline || new Response("Sem conexão com a internet.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (DEV || req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    // painel, login e API sempre direto na rede, sem tela offline guardada no meio
    if (/^\/(painel|entrar|auth|api)(\/|$)/.test(url.pathname)) return;
    event.respondWith(navegar(event, url.pathname));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || ICONES.includes(url.pathname)) {
    event.respondWith(arquivoFixo(event));
  }
  // todo o resto (dados, pré-busca do Next, API) segue para a rede sem passar por aqui
});

// ---------------------------------------------------------------------------
// Notificações
// ---------------------------------------------------------------------------
self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { title: "Saracura", body: event.data ? event.data.text() : "" };
  }
  const urgente = d.nivel === "alerta_maximo";
  event.waitUntil(
    self.registration.showNotification(d.title || "Saracura", {
      body: d.body || "",
      icon: "/icone-192.png",
      badge: "/badge-96.png",
      tag: d.tag || undefined,
      renotify: Boolean(d.tag),
      requireInteraction: urgente,
      lang: "pt-BR",
      data: { url: d.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let destino = new URL("/", self.location.origin);
  try {
    const u = new URL(event.notification.data?.url || "/", self.location.origin);
    // só abre endereços do próprio site
    if (u.origin === self.location.origin) destino = u;
  } catch {}
  event.waitUntil(
    (async () => {
      const abertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of abertas) {
        if (new URL(c.url).origin === destino.origin && "focus" in c) {
          await c.focus();
          if ("navigate" in c) return c.navigate(destino.href);
          return;
        }
      }
      return self.clients.openWindow(destino.href);
    })(),
  );
});
