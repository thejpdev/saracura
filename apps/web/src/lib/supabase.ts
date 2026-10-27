import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** URL e chave pública do Supabase. Aceita a URL copiada com o sufixo da API REST (https://<ref>.supabase.co/rest/v1/). */
export function supabaseEnv(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
  const key = process.env.SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

/**
 * Cliente anônimo para leitura de dados públicos em Server Components.
 * Usa só a anon key (o RLS decide o que ela vê). A service role key só aparece em lib/auth.ts, no servidor.
 */
let client: SupabaseClient | null | undefined;

export function publicClient(): SupabaseClient | null {
  if (client !== undefined) return client;
  const env = supabaseEnv();
  client = env ? createClient(env.url, env.key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return client;
}
