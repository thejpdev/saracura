import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente anônimo para leitura de dados públicos em Server Components.
 * Usa só a anon key (o RLS decide o que ela vê). A service role key nunca entra no app web.
 */
let client: SupabaseClient | null | undefined;

export function publicClient(): SupabaseClient | null {
  if (client !== undefined) return client;
  // Aceita a URL copiada com o sufixo da API REST (https://<ref>.supabase.co/rest/v1/).
  const url = process.env.SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
  const key = process.env.SUPABASE_ANON_KEY;
  client = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return client;
}
