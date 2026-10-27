import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { supabaseEnv } from "./supabase";
import type { MyOrg } from "./types";

/*
 * Camada de acesso da área logada. Tudo aqui lê a sessão da requisição, então só pode ser chamado
 * dentro de um <Suspense> (ou de server actions e route handlers). Os dados vêm com o token da pessoa
 * e o RLS do banco decide o que ela vê; nada daqui entra no cache público.
 */

export const ORG_COOKIE = "sr_org";

/** Cliente com a sessão da pessoa (cookies). Em Server Components a escrita de cookie é ignorada: o proxy renova. */
export async function userClient(): Promise<SupabaseClient> {
  const env = supabaseEnv();
  if (!env) throw new Error("Supabase não configurado (SUPABASE_URL e SUPABASE_ANON_KEY).");
  const store = await cookies();
  return createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Chamado de um Server Component: não dá para gravar cookie aqui.
        }
      },
    },
  });
}

/** Cliente com a service role key. Só para convites e cadastro de cliente; nunca chega ao navegador. */
export function adminClient(): SupabaseClient | null {
  const env = supabaseEnv();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env || !key) return null;
  return createClient(env.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function getUser(): Promise<User | null> {
  // Marca a renderização como dinâmica antes do supabase-js ler o relógio (Date.now) ao checar a sessão.
  await connection();
  if (!supabaseEnv()) return null;
  const db = await userClient();
  const { data } = await db.auth.getUser();
  return data.user;
}

export async function requireUser(next = "/painel"): Promise<User> {
  const user = await getUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(next)}`);
  return user;
}

export async function getMyOrgs(db: SupabaseClient): Promise<MyOrg[]> {
  const { data, error } = await db.rpc("my_orgs");
  if (error) throw new Error(`my_orgs: ${error.message}`);
  return (data ?? []) as MyOrg[];
}

/** Cliente escolhido no seletor (cookie), ou o primeiro da lista. */
export async function pickOrg(orgs: MyOrg[]): Promise<MyOrg | null> {
  const chosen = (await cookies()).get(ORG_COOKIE)?.value;
  return orgs.find((o) => o.id === chosen) ?? orgs[0] ?? null;
}

/** Endereço do site para links de e-mail (convite, link mágico, troca de senha). */
export async function siteUrl(): Promise<string> {
  if (process.env.SARACURA_SITE_URL) return process.env.SARACURA_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Só aceita caminhos internos, para um link de e-mail não virar redirecionamento para outro site. */
export function safeNext(next: unknown, fallback = "/painel"): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")
    ? next
    : fallback;
}
