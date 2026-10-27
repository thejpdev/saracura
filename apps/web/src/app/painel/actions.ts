"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { ORG_COOKIE, adminClient, getMyOrgs, requireUser, siteUrl, userClient } from "@/lib/auth";
import type { MemberRole } from "@/lib/types";

export type ActionState = { erro?: string; aviso?: string } | null;

const ROLES: MemberRole[] = ["admin", "coordenador", "tecnico", "leitura"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function trocarCliente(form: FormData) {
  await requireUser();
  const id = String(form.get("org") ?? "");
  (await cookies()).set(ORG_COOKIE, id, { path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/painel", "layout");
}

/** Confere que a pessoa é admin do cliente antes de qualquer mudança na equipe (o RLS confere de novo). */
async function adminOf(orgId: string) {
  await requireUser("/painel/equipe");
  const db = await userClient();
  const org = (await getMyOrgs(db)).find((o) => o.id === orgId);
  return org?.role === "admin" ? db : null;
}

function dbError(message: string): string {
  if (message.includes("pelo menos um admin")) return "O cliente precisa de pelo menos um administrador.";
  return "Não foi possível salvar. Tente de novo.";
}

export async function convidar(_: ActionState, form: FormData): Promise<ActionState> {
  const orgId = String(form.get("org") ?? "");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const role = String(form.get("role") ?? "") as MemberRole;
  if (!EMAIL.test(email)) return { erro: "Digite um e-mail válido." };
  if (!ROLES.includes(role)) return { erro: "Escolha o papel da pessoa." };
  const db = await adminOf(orgId);
  if (!db) return { erro: "Só administradores podem convidar pessoas." };
  const admin = adminClient();
  if (!admin) return { erro: "O servidor ainda não tem a chave de serviço do Supabase (SUPABASE_SERVICE_ROLE_KEY)." };

  // Quem já tem conta (de outro cliente, por exemplo) só ganha o vínculo; quem não tem recebe o convite.
  const { data: existing } = await admin.rpc("user_id_by_email", { p_email: email });
  let userId = existing as string | null;
  let convidado = false;
  if (!userId) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${await siteUrl()}/auth/confirmar?next=${encodeURIComponent("/entrar/definir-senha")}`,
    });
    if (error || !data.user) {
      return {
        erro:
          error?.status === 429
            ? "Limite de e-mails do Supabase atingido. Configure o envio pelo Resend (ver o guia) ou espere uma hora."
            : "Não foi possível enviar o convite. Confira o e-mail e tente de novo.",
      };
    }
    userId = data.user.id;
    convidado = true;
  }

  const { error } = await db.from("memberships").insert({ org_id: orgId, user_id: userId, role });
  if (error) return { erro: error.code === "23505" ? "Essa pessoa já faz parte da equipe." : dbError(error.message) };
  revalidatePath("/painel/equipe");
  return {
    aviso: convidado
      ? `Convite enviado para ${email}. A pessoa recebe um link para criar a senha.`
      : `${email} já tinha conta no Saracura e agora faz parte da equipe.`,
  };
}

export async function mudarPapel(_: ActionState, form: FormData): Promise<ActionState> {
  const orgId = String(form.get("org") ?? "");
  const userId = String(form.get("user") ?? "");
  const role = String(form.get("role") ?? "") as MemberRole;
  if (!ROLES.includes(role)) return { erro: "Papel inválido." };
  const db = await adminOf(orgId);
  if (!db) return { erro: "Só administradores podem mudar papéis." };
  const { error } = await db.from("memberships").update({ role }).eq("org_id", orgId).eq("user_id", userId);
  if (error) return { erro: dbError(error.message) };
  revalidatePath("/painel", "layout");
  return { aviso: "Papel atualizado." };
}

export async function remover(_: ActionState, form: FormData): Promise<ActionState> {
  const orgId = String(form.get("org") ?? "");
  const userId = String(form.get("user") ?? "");
  const db = await adminOf(orgId);
  if (!db) return { erro: "Só administradores podem remover pessoas." };
  const { error } = await db.from("memberships").delete().eq("org_id", orgId).eq("user_id", userId);
  if (error) return { erro: dbError(error.message) };
  revalidatePath("/painel", "layout");
  return { aviso: "Pessoa removida da equipe." };
}
