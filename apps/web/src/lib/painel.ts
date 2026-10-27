import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getMyOrgs, pickOrg, requireUser, userClient } from "./auth";
import type { MyOrg } from "./types";

/** Pessoa, cliente escolhido e conexão com a sessão dela. Para as páginas do painel (dentro de <Suspense>). */
export async function painelContext(next = "/painel"): Promise<{
  user: User;
  db: SupabaseClient;
  org: MyOrg | null;
  orgs: MyOrg[];
}> {
  const user = await requireUser(next);
  const db = await userClient();
  const orgs = await getMyOrgs(db);
  return { user, db, orgs, org: await pickOrg(orgs) };
}

/** Chama uma função do banco e devolve o resultado, ou nulo (com log) se falhar. */
export async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    console.error(`${fn}:`, error.message);
    return null;
  }
  return data as T;
}

/** Mensagem do banco que pode ir para a tela (as funções usam o código P0001 para erros de validação). */
export function friendlyError(error: { code?: string; message: string } | null): string {
  if (error?.code === "P0001") return error.message;
  return "Não foi possível salvar. Tente de novo em alguns segundos.";
}
