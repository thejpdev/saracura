import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext, userClient } from "@/lib/auth";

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
  let ok = false;
  if (tokenHash && type && TYPES.includes(type)) {
    ok = !(await db.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  } else if (code) {
    ok = !(await db.auth.exchangeCodeForSession(code)).error;
  }
  return NextResponse.redirect(new URL(ok ? next : "/entrar?erro=link", request.url));
}
