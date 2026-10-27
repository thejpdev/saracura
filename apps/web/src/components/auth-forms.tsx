"use client";

import Link from "next/link";
import { useActionState } from "react";
import { definirSenha, entrar, esqueciSenha, type FormState } from "@/app/(site)/entrar/actions";

function Message({ state }: { state: FormState }) {
  if (!state) return null;
  if (state.erro)
    return (
      <p className="sr-form-msg sr-form-erro" role="alert">
        {state.erro}
      </p>
    );
  return (
    <p className="sr-form-msg sr-form-ok" role="status">
      {state.aviso}
    </p>
  );
}

export function LoginForm({ next, erro }: { next: string; erro?: string }) {
  const [state, action, pending] = useActionState(entrar, erro ? { erro } : null);
  return (
    <form action={action} className="sr-form">
      <input type="hidden" name="next" value={next} />
      <label>
        E-mail
        <input name="email" type="email" autoComplete="email" required placeholder="voce@prefeitura.gov.br" />
      </label>
      <label>
        Senha
        <input name="senha" type="password" autoComplete="current-password" />
      </label>
      <Message state={state} />
      <button type="submit" name="intent" value="senha" className="sr-button" disabled={pending}>
        {pending ? "Entrando…" : "Entrar"}
      </button>
      <div className="sr-form-divider">
        <span>ou</span>
      </div>
      <button type="submit" name="intent" value="link" className="sr-button sr-button-ghost" disabled={pending} formNoValidate>
        Receber link de acesso por e-mail
      </button>
      <p className="sr-small sr-muted">
        <Link href="/entrar/esqueci">Esqueci minha senha</Link>
      </p>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(esqueciSenha, null);
  return (
    <form action={action} className="sr-form">
      <label>
        E-mail
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <Message state={state} />
      <button type="submit" className="sr-button" disabled={pending}>
        {pending ? "Enviando…" : "Enviar link para criar senha nova"}
      </button>
      <p className="sr-small">
        <Link href="/entrar">Voltar para entrar</Link>
      </p>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, action, pending] = useActionState(definirSenha, null);
  return (
    <form action={action} className="sr-form">
      <label>
        Senha nova
        <input name="senha" type="password" autoComplete="new-password" minLength={8} required />
        <span className="sr-small sr-muted">Pelo menos 8 caracteres.</span>
      </label>
      <label>
        Repita a senha
        <input name="confirma" type="password" autoComplete="new-password" minLength={8} required />
      </label>
      <Message state={state} />
      <button type="submit" className="sr-button" disabled={pending}>
        {pending ? "Salvando…" : "Salvar senha e entrar"}
      </button>
    </form>
  );
}
