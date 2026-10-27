import type { Metadata } from "next";
import { ForgotForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Esqueci minha senha" };

export default function EsqueciPage() {
  return (
    <main className="sr-auth">
      <div className="sr-auth-card">
        <h1>Esqueci minha senha</h1>
        <p className="sr-muted">Enviamos um link para você criar uma senha nova.</p>
        <ForgotForm />
      </div>
    </main>
  );
}
