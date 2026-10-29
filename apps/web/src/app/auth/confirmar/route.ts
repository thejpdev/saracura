import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext, siteUrl, userClient } from "@/lib/auth";

const TYPES: EmailOtpType[] = ["invite", "magiclink", "recovery", "signup", "email", "email_change"];

/**
 * Destino dos links enviados por e-mail (convite, link de acesso, troca de senha).
 * Os modelos de e-mail do Supabase apontam para cá com token_hash e type; ver docs/produto/area-logada.md.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const code = params.get("code");
  const fallback = type === "invite" || type === "recovery" ? "/entrar/definir-senha" : "/painel";
  const next = safeNext(params.get("next"), fallback);

  const db = await userClient();
  let erro: string | null = "link sem token";
  if (tokenHash && type && TYPES.includes(type)) {
    erro = (await db.auth.verifyOtp({ type, token_hash: tokenHash })).error?.message ?? null;
  } else if (code) {
    erro = (await db.auth.exchangeCodeForSession(code)).error?.message ?? null;
  }
  if (erro) console.warn(`auth/confirmar (${type ?? "code"}): ${erro}`);
  // base no domínio público: request.url, atrás do proxy, traz o endereço interno do contêiner
  return NextResponse.redirect(new URL(erro ? "/entrar?erro=link" : next, await siteUrl()));
}
