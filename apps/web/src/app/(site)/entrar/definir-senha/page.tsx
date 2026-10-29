import type { Metadata } from "next";
import { Suspense } from "react";
import { NewPasswordForm } from "@/components/auth-forms";
import { requireUser } from "@/lib/auth";
import { NOINDEX } from "@/lib/site";

export const metadata: Metadata = { title: "Criar senha", robots: NOINDEX };

export default function DefinirSenhaPage() {
  return (
    <main className="sr-auth">
      <div className="sr-auth-card">
        <h1>Crie sua senha</h1>
        <Suspense fallback={<p className="sr-muted">Carregando…</p>}>
          <Who />
        </Suspense>
        <NewPasswordForm />
      </div>
    </main>
  );
}

async function Who() {
  const user = await requireUser("/entrar/definir-senha");
  return (
    <p className="sr-muted">
      Você vai entrar como <strong>{user.email}</strong>. Depois é só usar este e-mail e a senha.
    </p>
  );
}
