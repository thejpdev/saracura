import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Renova a sessão do Supabase e protege o /painel. Roda só nas rotas da área logada e de login:
 * as páginas públicas não dependem de sessão e continuam em cache.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const { pathname, search } = request.nextUrl;

  // A sala de situação virou tela do painel; links antigos com município vão para a página pública dele.
  if (pathname === "/sala") {
    const to = request.nextUrl.clone();
    const m = request.nextUrl.searchParams.get("m");
    to.search = "";
    to.pathname = m && /^[a-z0-9-]+$/.test(m) ? `/${m}` : data.user ? "/painel/sala" : "/";
    return NextResponse.redirect(to);
  }

  if (!data.user && pathname.startsWith("/painel")) {
    const to = request.nextUrl.clone();
    to.pathname = "/entrar";
    to.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(to);
  }
  if (data.user && pathname === "/entrar") {
    const to = request.nextUrl.clone();
    const next = request.nextUrl.searchParams.get("next");
    to.pathname = next && next.startsWith("/") && !next.startsWith("//") ? next : "/painel";
    to.search = "";
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  matcher: ["/painel/:path*", "/entrar/:path*", "/auth/:path*", "/sala"],
};
