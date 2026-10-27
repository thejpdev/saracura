"use server";

import { redirect } from "next/navigation";
import { requireUser, safeNext, siteUrl, userClient } from "@/lib/auth";

export type FormState = { erro?: string; aviso?: string } | null;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Entrar com senha ou pedir o link de acesso por e-mail (o botão clicado decide). */
export async function entrar(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const next = safeNext(form.get("next"));
  if (!EMAIL.test(email)) return { erro: "Digite um e-mail válido." };
  const db = await userClient();

  if (form.get("intent") === "link") {
    const { error } = await db.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${await siteUrl()}/auth/confirmar?next=${encodeURIComponent(next)}` },
    });
    if (error && error.status === 429) return { erro: "Muitos pedidos seguidos. Espere um minuto e tente de novo." };
    // Mesma resposta para e-mail com ou sem acesso, para não revelar quem tem conta.
    return { aviso: "Se este e-mail tiver acesso ao Saracura, o link chega em instantes. Confira também o spam." };
  }

  const password = String(form.get("senha") ?? "");
  if (!password) return { erro: "Digite a senha, ou peça um link de acesso por e-mail." };
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) {
    return {
      erro:
        error.status === 429
          ? "Muitas tentativas seguidas. Espere um minuto e tente de novo."
          : "E-mail ou senha incorretos. Se ainda não criou sua senha, use o link do convite ou peça um link de acesso.",
    };
  }
  redirect(next);
}

export async function esqueciSenha(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) return { erro: "Digite um e-mail válido." };
  const db = await userClient();
  await db.auth.resetPasswordForEmail(email, {
    redirectTo: `${await siteUrl()}/auth/confirmar?next=${encodeURIComponent("/entrar/definir-senha")}`,
  });
  return { aviso: "Se este e-mail tiver acesso ao Saracura, enviamos um link para criar uma senha nova." };
}

export async function definirSenha(_: FormState, form: FormData): Promise<FormState> {
  await requireUser("/entrar/definir-senha");
  const senha = String(form.get("senha") ?? "");
  const confirma = String(form.get("confirma") ?? "");
  if (senha.length < 8) return { erro: "A senha precisa ter pelo menos 8 caracteres." };
  if (senha !== confirma) return { erro: "As duas senhas não são iguais." };
  const db = await userClient();
  const { error } = await db.auth.updateUser({ password: senha });
  if (error) {
    return {
      erro: error.code === "same_password" ? "Escolha uma senha diferente da atual." : "Não foi possível salvar a senha. Tente de novo.",
    };
  }
  redirect("/painel?senha=ok");
}

export async function sair() {
  const db = await userClient();
  await db.auth.signOut();
  redirect("/");
}
