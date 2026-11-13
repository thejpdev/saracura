/**
 * Notificações no aparelho (Web Push), lado do navegador. Usado pelo botão "Receber alertas" da página do município
 * e pela tela de notificações do painel. Nada aqui vai ao banco sozinho: só quando a pessoa ativa ou cancela.
 */

/** O navegador sabe receber notificação push? (Chrome, Edge, Firefox, Safari 16.4+ e o app instalado no iPhone) */
export function suportaPush(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** iPhone ou iPad (o iPadOS se apresenta como Mac, mas tem tela de toque) */
export function ehIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

/** Aberto como app instalado (tela de início), e não numa aba do navegador */
export function instalado(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** No iPhone, o push só existe com o Saracura instalado na tela de início */
export function iosPrecisaInstalar(): boolean {
  return ehIOS() && !instalado();
}

/** Registra o service worker (public/sw.js). Em desenvolvimento ele não guarda arquivos, só recebe as notificações. */
export async function registrarSW(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const url = process.env.NODE_ENV === "production" ? "/sw.js" : "/sw.js?dev=1";
  await navigator.serviceWorker.register(url, { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

export async function assinaturaAtual(): Promise<PushSubscription | null> {
  if (!suportaPush()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function base64UrlParaBytes(texto: string): Uint8Array<ArrayBuffer> {
  const b64 = (texto + "=".repeat((4 - (texto.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function mesmaChave(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.length) return false;
  const v = new Uint8Array(a);
  return v.every((x, i) => x === b[i]);
}

export class PushErro extends Error {}

/** Dados da inscrição que o servidor guarda: endereço de entrega e as duas chaves públicas. */
export type Inscricao = { endpoint: string; p256dh: string; auth: string };

function paraInscricao(s: PushSubscription): Inscricao {
  const j = s.toJSON();
  if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) throw new PushErro("O navegador não devolveu a inscrição.");
  return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth };
}

/**
 * Pede a permissão (se ainda não houver), registra o service worker e inscreve o aparelho com a chave do Saracura.
 * Deve ser chamado a partir de um toque da pessoa: o navegador só mostra o pedido de permissão assim.
 */
export async function inscreverAparelho(): Promise<Inscricao> {
  if (!suportaPush()) throw new PushErro("Este navegador não recebe notificações.");
  const permissao = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permissao !== "granted") {
    throw new PushErro(
      "As notificações estão bloqueadas para o Saracura. Libere em Configurações do site, no cadeado ao lado do endereço.",
    );
  }
  const resp = await fetch("/api/alertas", { cache: "no-store" });
  const { chave } = (await resp.json().catch(() => ({}))) as { chave?: string };
  if (!resp.ok || !chave) throw new PushErro("As notificações ainda não foram ligadas no servidor.");
  const reg = await registrarSW();
  if (!reg) throw new PushErro("Este navegador não recebe notificações.");
  const chaveBytes = base64UrlParaBytes(chave);
  let sub = await reg.pushManager.getSubscription();
  // inscrição feita com outra chave (o par VAPID mudou): refaz
  if (sub && !mesmaChave(sub.options.applicationServerKey, chaveBytes)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes });
  return paraInscricao(sub);
}

/** Nome curto do aparelho, para a pessoa reconhecer na lista do painel ("Chrome no Android") */
export function nomeAparelho(): string {
  const ua = navigator.userAgent;
  const nav = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Navegador";
  const so = ehIOS()
    ? /iPad/.test(ua) || navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)
      ? "iPad"
      : "iPhone"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /Linux/.test(ua)
            ? "Linux"
            : "computador";
  return instalado() ? `App no ${so}` : `${nav} no ${so}`;
}

/** SHA-256 em hexadecimal: o painel compara o resumo do endereço para saber qual aparelho é este */
export async function sha256(texto: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// Municípios seguidos neste aparelho (só para o botão saber o estado sem perguntar ao servidor a cada visita)
// ---------------------------------------------------------------------------
const CHAVE_LOCAL = "sr-alertas";

export function municipiosSeguidos(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_LOCAL) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function guardarSeguidos(lista: string[]) {
  try {
    localStorage.setItem(CHAVE_LOCAL, JSON.stringify([...new Set(lista)]));
  } catch {}
}
