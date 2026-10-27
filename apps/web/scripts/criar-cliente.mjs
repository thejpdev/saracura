#!/usr/bin/env node
/**
 * Cadastra um cliente (prefeitura, consórcio, estado ou empresa), liga os municípios e convida o primeiro admin.
 * Usa a service role key, então roda só na máquina de quem administra o Saracura, nunca no navegador.
 *
 *   node apps/web/scripts/criar-cliente.mjs \
 *     --nome "Defesa Civil de Itapetinga" --tipo prefeitura \
 *     --municipios itapetinga-ba[,outro-slug] --admin pessoa@prefeitura.gov.br \
 *     [--site https://saracura.app]
 *
 * Lê SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do ambiente ou do .env na raiz do repositório.
 * Rodar de novo com o mesmo nome não duplica: reaproveita o cliente e só acrescenta o que faltar.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
try {
  for (const line of readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
} catch {
  // sem .env: usa só o ambiente
}

const { values: a } = parseArgs({
  options: {
    nome: { type: "string" },
    tipo: { type: "string", default: "prefeitura" },
    municipios: { type: "string" },
    admin: { type: "string" },
    site: { type: "string", default: process.env.SARACURA_SITE_URL ?? "http://localhost:3000" },
  },
});

function fail(msg) {
  console.error(`Erro: ${msg}`);
  process.exit(1);
}

if (!a.nome || !a.municipios || !a.admin) {
  fail('informe --nome, --municipios e --admin. Exemplo: --nome "Defesa Civil de Itapetinga" --municipios itapetinga-ba --admin pessoa@prefeitura.gov.br');
}
if (!["prefeitura", "consorcio", "estado", "empresa"].includes(a.tipo)) fail("--tipo deve ser prefeitura, consorcio, estado ou empresa.");
const url = process.env.SUPABASE_URL?.trim().replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) fail("defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env da raiz.");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const slug = a.nome
  .normalize("NFD")
  .replace(/[̀-ͯ]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "");

// 1. Municípios
const slugs = a.municipios.split(",").map((s) => s.trim()).filter(Boolean);
const { data: muns, error: munErr } = await db.from("municipalities").select("ibge_code, nome, uf, slug").in("slug", slugs);
if (munErr) fail(munErr.message);
const missing = slugs.filter((s) => !muns.some((m) => m.slug === s));
if (missing.length) fail(`municípios não encontrados: ${missing.join(", ")}. Use o final do endereço da página, ex.: itapetinga-ba.`);

// 2. Cliente
let { data: org } = await db.from("organizations").select("id, nome").eq("slug", slug).maybeSingle();
if (!org) {
  const { data, error } = await db.from("organizations").insert({ nome: a.nome, kind: a.tipo, slug }).select("id, nome").single();
  if (error) fail(error.message);
  org = data;
  console.log(`Cliente criado: ${org.nome}`);
} else {
  console.log(`Cliente já existia: ${org.nome}`);
}

const { error: omErr } = await db
  .from("org_municipalities")
  .upsert(muns.map((m) => ({ org_id: org.id, ibge_code: m.ibge_code })), { ignoreDuplicates: true });
if (omErr) fail(omErr.message);
console.log(`Municípios: ${muns.map((m) => `${m.nome} (${m.uf})`).join(", ")}`);

// 3. Admin: conta existente ganha o vínculo; e-mail novo recebe convite
const email = a.admin.trim().toLowerCase();
const { data: existing, error: idErr } = await db.rpc("user_id_by_email", { p_email: email });
if (idErr) fail(`${idErr.message} (a migration 14 foi aplicada?)`);
let userId = existing;
if (!userId) {
  const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${a.site.replace(/\/$/, "")}/auth/confirmar?next=${encodeURIComponent("/entrar/definir-senha")}`,
  });
  if (error) fail(`convite não enviado: ${error.message}`);
  userId = data.user.id;
  console.log(`Convite enviado para ${email}`);
} else {
  console.log(`${email} já tinha conta`);
}
const { error: memErr } = await db
  .from("memberships")
  .upsert({ org_id: org.id, user_id: userId, role: "admin" }, { onConflict: "org_id,user_id" });
if (memErr) fail(memErr.message);
console.log(`${email} é admin de ${org.nome}. Pronto.`);
