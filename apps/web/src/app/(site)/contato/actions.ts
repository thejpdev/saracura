"use server";

import { headers } from "next/headers";
import { ASSUNTO_LABEL, CONTATO_EMAIL, parseAssunto } from "@/lib/contato";

export type ContatoState = { erro?: string; aviso?: string; enviado?: boolean } | null;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_URL = "https://api.resend.com/emails";

// Limite de envios por endereço de origem, em memória (cada instância do Cloud Run tem o seu): segura robô e
// clique repetido sem precisar de banco. O teto geral protege a cota do Resend se muitos endereços tentarem.
const JANELA_MS = 10 * 60 * 1000;
const POR_IP = 3;
const GERAL_POR_JANELA = 40;
const envios = new Map<string, number[]>();
let geral: number[] = [];

function permitir(ip: string): boolean {
  const agora = Date.now();
  const recentes = (envios.get(ip) ?? []).filter((t) => agora - t < JANELA_MS);
  geral = geral.filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= POR_IP || geral.length >= GERAL_POR_JANELA) return false;
  recentes.push(agora);
  geral.push(agora);
  envios.set(ip, recentes);
  if (envios.size > 5000) envios.clear(); // não deixa o mapa crescer sem fim
  return true;
}

/** Texto de uma linha, sem quebras (vai no assunto do e-mail) e com tamanho máximo. */
const linha = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Envia a mensagem do formulário de contato para a caixa do Saracura, com o e-mail da pessoa no "responder para". */
export async function enviarContato(_: ContatoState, form: FormData): Promise<ContatoState> {
  // Campo escondido que só robô preenche: finge que deu certo para ele não tentar de novo
  if (String(form.get("site") ?? "").trim()) return { enviado: true, aviso: "Mensagem enviada." };

  const assunto = parseAssunto(form.get("assunto"));
  const nome = linha(form.get("nome"), 120);
  const email = linha(form.get("email"), 200).toLowerCase();
  const telefone = linha(form.get("telefone"), 40);
  const organizacao = linha(form.get("organizacao"), 160);
  const municipio = linha(form.get("municipio"), 120);
  const mensagem = String(form.get("mensagem") ?? "").trim().slice(0, 4000);

  if (!nome) return { erro: "Digite o seu nome." };
  if (!EMAIL.test(email)) return { erro: "Digite um e-mail válido, para podermos responder." };
  if (assunto !== "outro" && !organizacao)
    return { erro: assunto === "empresa" ? "Digite o nome da empresa." : "Digite o nome da prefeitura ou do órgão." };
  if (mensagem.length < 10) return { erro: "Escreva a mensagem (pelo menos algumas palavras)." };
  if ((mensagem.match(/https?:\/\//gi) ?? []).length > 3) return { erro: "A mensagem tem links demais. Tire alguns e envie de novo." };

  const chave = process.env.RESEND_API_KEY;
  if (!chave) return { erro: `O formulário está fora do ar no momento. Escreva direto para ${CONTATO_EMAIL}.` };

  const h = await headers();
  const ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!permitir(ip)) return { erro: `Muitos envios seguidos. Espere alguns minutos ou escreva para ${CONTATO_EMAIL}.` };

  const ficha = [
    `Assunto: ${ASSUNTO_LABEL[assunto]}`,
    `Nome: ${nome}`,
    `E-mail: ${email}`,
    telefone && `Telefone: ${telefone}`,
    organizacao && `${assunto === "empresa" ? "Empresa" : "Prefeitura ou órgão"}: ${organizacao}`,
    municipio && `Município: ${municipio}`,
  ].filter(Boolean);
  const texto = `${ficha.join("\n")}\n\n${mensagem}\n\n--\nEnviado pelo formulário de contato do site. Responda este e-mail para falar com a pessoa.`;

  try {
    const r = await fetch(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.SARACURA_EMAIL_FROM || "Saracura <nao-responda@saracura.app.br>",
        to: [CONTATO_EMAIL],
        reply_to: email,
        subject: `Contato pelo site: ${ASSUNTO_LABEL[assunto]}${organizacao ? ` · ${organizacao}` : ` · ${nome}`}`,
        text: texto,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
  } catch (e) {
    console.error("contato:", e);
    return { erro: `Não conseguimos enviar agora. Tente de novo em instantes ou escreva para ${CONTATO_EMAIL}.` };
  }
  return { enviado: true, aviso: "Mensagem enviada. Respondemos no e-mail que você informou." };
}
