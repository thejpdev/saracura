"use server";

import { requireUser, userClient } from "@/lib/auth";
import { friendlyError } from "@/lib/painel";
import type { ActionState } from "../actions";

/** O que a pessoa escolheu receber neste aparelho (a função do banco valida tudo de novo). */
export type PreferenciasPush = { tipos: string[]; nivel_min: string };
export type InscricaoPush = { endpoint: string; p256dh: string; auth: string };

const TIPOS = new Set(["nivel", "rio", "ocorrencia", "normal"]);
const NIVEIS = new Set(["atencao", "alerta", "alerta_maximo"]);

export async function salvarNotificacoes(
  org: string,
  inscricao: InscricaoPush,
  aparelho: string,
  pref: PreferenciasPush,
): Promise<ActionState & { id?: string }> {
  await requireUser("/painel/notificacoes");
  const tipos = pref.tipos.filter((t) => TIPOS.has(t));
  if (tipos.length === 0) return { erro: "Escolha pelo menos um tipo de aviso, ou desative as notificações." };
  if (!NIVEIS.has(pref.nivel_min)) return { erro: "Escolha o nível mínimo." };
  const db = await userClient();
  const { data, error } = await db.rpc("push_equipe_salvar", {
    p_org: org,
    p_endpoint: inscricao.endpoint,
    p_p256dh: inscricao.p256dh,
    p_auth: inscricao.auth,
    p_aparelho: aparelho.slice(0, 60),
    p_tipos: tipos,
    p_nivel_min: pref.nivel_min,
  });
  if (error) return { erro: friendlyError(error) };
  return { aviso: "Notificações salvas neste aparelho.", id: data as string };
}

/** Remove um aparelho da pessoa: pelo id (lista) ou pelo endereço (o próprio aparelho). */
export async function removerAparelho(org: string, alvo: { id?: string; endpoint?: string }): Promise<ActionState> {
  await requireUser("/painel/notificacoes");
  const db = await userClient();
  const { error } = await db.rpc("push_equipe_remover", {
    p_org: org,
    p_id: alvo.id ?? null,
    p_endpoint: alvo.endpoint ?? null,
  });
  if (error) return { erro: friendlyError(error) };
  return { aviso: "Aparelho removido. Ele não recebe mais notificações do painel." };
}
