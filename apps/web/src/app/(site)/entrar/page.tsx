import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth-forms";
import { safeNext } from "@/lib/auth";
import { NOINDEX } from "@/lib/site";

export const metadata: Metadata = { title: "Entrar", robots: NOINDEX };

const ERROS: Record<string, string> = {
  link: "O link expirou ou já foi usado. Peça um link novo abaixo.",
};

export default function EntrarPage(props: PageProps<"/entrar">) {
  return (
    <main className="sr-auth">
      <div className="sr-auth-card">
        <h1>Entrar no painel</h1>
        <p className="sr-muted">Área da Defesa Civil e das equipes que usam o Saracura.</p>
        <Suspense fallback={null}>
          <Form searchParams={props.searchParams} />
        </Suspense>
      </div>
      <p className="sr-auth-foot sr-small sr-muted">
        O acesso é por convite. Sua prefeitura ainda não usa o Saracura?{" "}
        <Link href="/para-prefeituras">Conheça o painel completo</Link>.
      </p>
    </main>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/entrar">, "searchParams">) {
  const { next, erro } = await searchParams;
  return <LoginForm next={safeNext(next)} erro={typeof erro === "string" ? ERROS[erro] : undefined} />;
}
