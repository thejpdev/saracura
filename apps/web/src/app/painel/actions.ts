"use server";

import { cookies } from "next/headers";
import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { ORG_COOKIE, adminClient, getMyOrgs, requireUser, siteUrl, userClient } from "@/lib/auth";
import { friendlyError } from "@/lib/painel";
import { gerarResumo, iaConfigurada } from "@/lib/resumo-ia";
import type { MemberRole, PlaceHit } from "@/lib/types";

export type ActionState = { erro?: string; aviso?: string } | null;

const ROLES: MemberRole[] = ["admin", "coordenador", "tecnico", "leitura"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function trocarCliente(form: FormData) {
  await requireUser();
  const id = String(form.get("org") ?? "");
  (await cookies()).set(ORG_COOKIE, id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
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
  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const role = String(form.get("role") ?? "") as MemberRole;
  if (!EMAIL.test(email)) return { erro: "Digite um e-mail válido." };
  if (!ROLES.includes(role)) return { erro: "Escolha o papel da pessoa." };
  const db = await adminOf(orgId);
  if (!db) return { erro: "Só administradores podem convidar pessoas." };
  const admin = adminClient();
  if (!admin)
    return {
      erro: "O servidor ainda não tem a chave de serviço do Supabase (SUPABASE_SERVICE_ROLE_KEY).",
    };

  // Quem já tem conta (de outro cliente, por exemplo) só ganha o vínculo; quem não tem recebe o convite.
  const { data: existing } = await admin.rpc("user_id_by_email", {
    p_email: email,
  });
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
  if (error)
    return {
      erro: error.code === "23505" ? "Essa pessoa já faz parte da equipe." : dbError(error.message),
    };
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
  // Ninguém muda o próprio papel: quem se rebaixa sem querer não consegue voltar sozinho.
  if (userId === (await requireUser("/painel/equipe")).id)
    return { erro: "Você não pode mudar o seu próprio papel. Peça a outro administrador." };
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

// ---------------------------------------------------------------------------
// Alertas, contatos, plano e ocorrências: as funções do banco conferem o papel de quem chama.
// ---------------------------------------------------------------------------

const NIVEIS = ["atencao", "alerta", "alerta_maximo"] as const;
const JANELAS = ["chuva_1h", "chuva_24h", "chuva_72h"] as const;

async function call(fn: string, args: Record<string, unknown>, next: string) {
  await requireUser(next);
  const db = await userClient();
  return db.rpc(fn, args);
}

function numero(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "")
    .trim()
    .replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export async function salvarAlertas(_: ActionState, form: FormData): Promise<ActionState> {
  const org = String(form.get("org") ?? "");
  const referencia = form.get("acao") === "referencia";
  const limiares = [];
  if (!referencia) {
    for (const perfil of ["padrao", "muito_alto"]) {
      for (const nivel of NIVEIS) {
        const row: Record<string, unknown> = { perfil, nivel };
        for (const j of JANELAS) {
          const v = numero(form.get(`${perfil}.${nivel}.${j}`));
          if (Number.isNaN(v)) return { erro: "Use só números nos limiares (em mm)." };
          row[j] = v;
        }
        limiares.push(row);
      }
    }
  }
  const auto = String(form.get("ocorrencia_auto") ?? "");
  const { error } = await call(
    "save_alert_settings",
    {
      p_org: org,
      p_limiares: limiares,
      p_usar_aviso: form.get("usar_aviso") === "on",
      p_ocorrencia_auto: auto,
    },
    "/painel/alertas",
  );
  if (error) return { erro: friendlyError(error) };
  revalidatePath("/painel", "layout");
  return {
    aviso: referencia
      ? "Limiares de referência restaurados."
      : "Alertas salvos. O nível dos setores já foi recalculado.",
  };
}

export async function salvarCotas(_: ActionState, form: FormData): Promise<ActionState> {
  const org = String(form.get("org") ?? "");
  const cotas = [];
  for (const station of form.getAll("estacao").map(String)) {
    const row: Record<string, unknown> = { station };
    for (const nivel of NIVEIS) {
      const v = numero(form.get(`${station}.${nivel}`));
      if (Number.isNaN(v)) return { erro: "Use só números nas cotas (em cm)." };
      row[nivel] = v;
    }
    cotas.push(row);
  }
  const { error } = await call("save_river_stages", { p_org: org, p_cotas: cotas }, "/painel/alertas");
  if (error) return { erro: friendlyError(error) };
  revalidatePath("/painel", "layout");
  return { aviso: "Cotas dos rios salvas." };
}

export async function salvarContato(_: ActionState, form: FormData): Promise<ActionState> {
  const id = String(form.get("id") ?? "");
  const { error } = await call(
    "save_contact",
    {
      p_org: String(form.get("org") ?? ""),
      p_id: id || null,
      p_nome: String(form.get("nome") ?? ""),
      p_email: String(form.get("email") ?? ""),
      p_papel: String(form.get("papel") ?? ""),
      p_niveis: form.getAll("niveis").map(String),
    },
    "/painel/contatos",
  );
  if (error) return { erro: friendlyError(error) };
  revalidatePath("/painel/contatos");
  return { aviso: id ? "Contato atualizado." : "Contato adicionado." };
}

export async function salvarLocal(_: ActionState, form: FormData): Promise<ActionState> {
  const id = String(form.get("id") ?? "");
  const lat = numero(form.get("lat"));
  const lon = numero(form.get("lon"));
  if (lat == null || lon == null || Number.isNaN(lat) || Number.isNaN(lon))
    return { erro: "Escolha onde fica o local: busque pelo nome ou endereço, ou use “Estou no local”." };
  const capacidade = numero(form.get("capacidade"));
  if (Number.isNaN(capacidade)) return { erro: "Use só números na capacidade (pessoas)." };
  const { error } = await call(
    "save_place",
    {
      p_org: String(form.get("org") ?? ""),
      p_id: id || null,
      p_tipo: String(form.get("tipo") ?? ""),
      p_nome: String(form.get("nome") ?? ""),
      p_lat: lat,
      p_lon: lon,
      p_subtipo: String(form.get("subtipo") ?? ""),
      p_endereco: String(form.get("endereco") ?? ""),
      p_capacidade: capacidade == null ? null : Math.round(capacidade),
    },
    "/painel/locais",
  );
  if (error) return { erro: friendlyError(error) };
  revalidatePath("/painel", "layout");
  return { aviso: id ? "Local atualizado." : "Local cadastrado." };
}

/** Escolas e unidades de saúde dos municípios do cliente, pelo nome (cadastro de local a partir de um que já existe). */
export async function buscarLocais(org: string, q: string): Promise<PlaceHit[]> {
  const { data, error } = await call("search_places", { p_org: org, p_q: q.slice(0, 120) }, "/painel/locais");
  if (error) {
    console.error("search_places:", error.message);
    return [];
  }
  return (data ?? []) as PlaceHit[];
}

export type LinhaImportada = { linha: number; nome: string; lat: string; lon: string; tipo?: string; subtipo?: string; endereco?: string };
export type ResultadoImportacao = { criados: number; repetidos: number; erros: { linha: number; erro: string }[] };

/** Importa locais de uma planilha (já lida no navegador). Cada linha passa pelas mesmas regras do cadastro. */
export async function importarLocais(
  org: string,
  linhas: LinhaImportada[],
): Promise<{ erro?: string; resultado?: ResultadoImportacao }> {
  const { data, error } = await call("import_places", { p_org: org, p_itens: linhas.slice(0, 2000) }, "/painel/locais");
  if (error) return { erro: friendlyError(error) };
  revalidatePath("/painel", "layout");
  return { resultado: data as ResultadoImportacao };
}

export async function apagarLocal(form: FormData) {
  await call(
    "delete_place",
    {
      p_org: String(form.get("org") ?? ""),
      p_id: String(form.get("id") ?? ""),
    },
    "/painel/locais",
  );
  revalidatePath("/painel", "layout");
}

export async function removerContato(form: FormData) {
  await call(
    "delete_contact",
    {
      p_org: String(form.get("org") ?? ""),
      p_id: String(form.get("id") ?? ""),
    },
    "/painel/contatos",
  );
  revalidatePath("/painel/contatos");
}

export async function salvarPlano(_: ActionState, form: FormData): Promise<ActionState> {
  // A tela manda uma ação por campo "item"; o texto colado com várias linhas também é aceito.
  const itens = form
    .getAll("item")
    .flatMap((v) => String(v).split(/\r?\n/))
    .map((l) => l.replace(/^\s*[-•*\d.)]+\s*/, "").trim())
    .filter(Boolean);
  const { error } = await call(
    "save_plan",
    {
      p_org: String(form.get("org") ?? ""),
      p_nivel: String(form.get("nivel") ?? ""),
      p_itens: itens,
    },
    "/painel/plano",
  );
  if (error) return { erro: friendlyError(error) };
  revalidatePath("/painel/plano");
  return {
    aviso: itens.length
      ? `${itens.length} ${itens.length === 1 ? "item salvo" : "itens salvos"}.`
      : "Checklist esvaziado.",
  };
}

export async function abrirOcorrencia(_: ActionState, form: FormData): Promise<ActionState> {
  const { data, error } = await call(
    "open_incident",
    {
      p_org: String(form.get("org") ?? ""),
      p_ibge: String(form.get("ibge") ?? ""),
      p_titulo: String(form.get("titulo") ?? ""),
      p_nivel: String(form.get("nivel") ?? ""),
    },
    "/painel/ocorrencias",
  );
  if (error || !data) return { erro: friendlyError(error) };
  revalidatePath("/painel", "layout");
  redirect(`/painel/ocorrencias/${data}`);
}

/**
 * Botão "Gerar resumo agora": o banco confere quem pede e os limites (10 min por ocorrência, 20 por dia por
 * cliente) e devolve os dados; o modelo escreve; a gravação usa a chave de serviço, que a equipe não tem.
 */
export async function pedirResumoIa(_: ActionState, form: FormData): Promise<ActionState> {
  const id = String(form.get("id") ?? "");
  const admin = adminClient();
  if (!iaConfigurada() || !admin) return { erro: "O resumo por IA não está ligado neste servidor." };
  const user = await requireUser(`/painel/ocorrencias/${id}`);
  const db = await userClient();
  const { data, error } = await db.rpc("request_incident_summary", { p_id: id });
  if (error || !data) return { erro: friendlyError(error) };
  const pedido = data as { nivel: string; contexto: unknown };
  let r: Awaited<ReturnType<typeof gerarResumo>>;
  try {
    r = await gerarResumo(pedido.contexto);
  } catch (e) {
    console.error("resumo IA:", e instanceof Error ? e.message : e);
    return { erro: "A IA não respondeu agora. Tente de novo em alguns minutos." };
  }
  const { error: erroGravar } = await admin.rpc("save_incident_summary", {
    p_id: id,
    p_nivel: pedido.nivel,
    p_resumo: r.resumo,
    p_passos: r.passos,
    p_modelo: r.modelo,
    p_contexto: pedido.contexto,
    p_pedido_por: user.id,
  });
  if (erroGravar) {
    console.error("save_incident_summary:", erroGravar.message);
    return { erro: "Não foi possível salvar o resumo. Tente de novo." };
  }
  revalidatePath(`/painel/ocorrencias/${id}`);
  return { aviso: "Resumo atualizado." };
}

export async function mudarOcorrencia(_: ActionState, form: FormData): Promise<ActionState> {
  const id = String(form.get("id") ?? "");
  const { error } = await call(
    "update_incident",
    {
      p_id: id,
      p_status: String(form.get("status") ?? "") || null,
      p_nivel: String(form.get("nivel") ?? "") || null,
      p_resumo: String(form.get("resumo") ?? "") || null,
    },
    `/painel/ocorrencias/${id}`,
  );
  if (error) return { erro: friendlyError(error) };
  revalidatePath("/painel", "layout");
  return { aviso: "Ocorrência atualizada." };
}

export async function anotar(_: ActionState, form: FormData): Promise<ActionState> {
  const id = String(form.get("id") ?? "");
  const texto = String(form.get("texto") ?? "").trim();
  if (!texto) return { erro: "Escreva a anotação." };
  const { error } = await call("add_incident_note", { p_id: id, p_texto: texto }, `/painel/ocorrencias/${id}`);
  if (error) return { erro: friendlyError(error) };
  revalidatePath(`/painel/ocorrencias/${id}`);
  return { aviso: "Anotação registrada na linha do tempo." };
}

export async function marcarAcao(form: FormData) {
  const incidente = String(form.get("incidente") ?? "");
  await call(
    "set_incident_action",
    {
      p_action: String(form.get("acao") ?? ""),
      p_status: String(form.get("status") ?? ""),
    },
    `/painel/ocorrencias/${incidente}`,
  );
  revalidatePath(`/painel/ocorrencias/${incidente}`);
}

const FOTO_MAX = 5 * 1024 * 1024;

/** Envia uma foto da ocorrência ao Storage (bucket privado) e registra na linha do tempo. */
export async function enviarFoto(form: FormData): Promise<ActionState> {
  const org = String(form.get("org") ?? "");
  const incidente = String(form.get("incidente") ?? "");
  const acao = String(form.get("acao") ?? "") || null;
  const foto = form.get("foto");
  if (!(foto instanceof File) || foto.size === 0) return { erro: "Escolha uma foto." };
  if (!foto.type.startsWith("image/")) return { erro: "O arquivo precisa ser uma imagem." };
  if (foto.size > FOTO_MAX) return { erro: "Foto grande demais (máximo 5 MB)." };

  await requireUser(`/painel/ocorrencias/${incidente}`);
  const db = await userClient();
  const ext = foto.type === "image/png" ? "png" : foto.type === "image/webp" ? "webp" : "jpg";
  const path = `${org}/${incidente}/${crypto.randomUUID()}.${ext}`;
  const bucket = db.storage.from("ocorrencias");
  const up = await bucket.upload(path, foto, { contentType: foto.type, upsert: false });
  if (up.error) {
    console.error("foto:", up.error.message);
    return { erro: "Não foi possível enviar a foto. Confira se você pode marcar ações nesta ocorrência." };
  }
  const { error } = await db.rpc("add_incident_photo", {
    p_incident: incidente,
    p_path: path,
    p_legenda: String(form.get("legenda") ?? "") || null,
    p_action: acao,
  });
  if (error) {
    await bucket.remove([path]);
    return { erro: friendlyError(error) };
  }
  revalidatePath(`/painel/ocorrencias/${incidente}`);
  return { aviso: "Foto enviada." };
}

export async function apagarFoto(form: FormData) {
  const incidente = String(form.get("incidente") ?? "");
  const { data: path, error } = await call(
    "delete_incident_photo",
    { p_id: String(form.get("foto") ?? "") },
    `/painel/ocorrencias/${incidente}`,
  );
  if (!error && path) {
    const db = await userClient();
    const rm = await db.storage.from("ocorrencias").remove([path as string]);
    if (rm.error) console.error("apagar foto:", rm.error.message);
  }
  revalidatePath(`/painel/ocorrencias/${incidente}`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Escolhe os abrigos do município que aparecem no Kit 72 horas público (e no cartaz). */
export async function publicarAbrigosKit(_: ActionState, form: FormData): Promise<ActionState> {
  const org = String(form.get("org") ?? "");
  const ibge = String(form.get("ibge") ?? "");
  if (!UUID.test(org) || !/^\d{7}$/.test(ibge)) return { erro: "Escolha o município de novo." };
  const ids = form
    .getAll("abrigo")
    .map(String)
    .filter((id) => UUID.test(id))
    .slice(0, 200);
  const { error } = await call("set_kit_shelters", { p_org: org, p_ibge: ibge, p_ids: ids }, "/painel/campanha");
  if (error) return { erro: friendlyError(error) };
  // a página pública do kit lê os abrigos com cache: a próxima visita já busca a lista nova
  updateTag(`kit:${ibge}`);
  revalidatePath("/painel/campanha");
  return {
    aviso: ids.length
      ? `${ids.length === 1 ? "1 abrigo publicado" : `${ids.length} abrigos publicados`} no Kit 72 horas.`
      : "Nenhum abrigo no Kit 72 horas.",
  };
}
