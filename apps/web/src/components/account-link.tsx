import { cookies } from "next/headers";
import Link from "next/link";

/**
 * "Entrar" ou "Meu painel" no cabeçalho. Só olha se existe o cookie de sessão do Supabase (sem ir ao
 * servidor de autenticação): o /painel confere a sessão de verdade.
 */
export async function AccountLink({ className }: { className?: string }) {
  const logged = (await cookies()).getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  return <Link href={logged ? "/painel" : "/entrar"} className={className}>{logged ? "Meu painel" : "Entrar"}</Link>;
}
