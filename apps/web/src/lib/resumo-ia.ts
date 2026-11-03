/**
 * Resumo da situação por IA pedido pelo botão da ocorrência (migration 35). Só roda no servidor.
 *
 * É o mesmo pedido que o worker faz (apps/worker/saracura_worker/resumo_ia.py): mesmas instruções, mesmo
 * provedor e mesmo formato de resposta. Mudou um, mude o outro.
 */
const INSTRUCOES = `Você apoia a Defesa Civil de um município brasileiro durante uma ocorrência de chuva.
Abaixo estão os dados da situação agora, em JSON, tirados do painel do Saracura (chuva medida por pluviômetros do
Cemaden e da ANA, avisos do INMET e setores de risco do Serviço Geológico do Brasil).

Escreva em português do Brasil, em tom direto e profissional, para a equipe de plantão:
1. RESUMO: no máximo 3 frases dizendo o que está acontecendo, onde e quantas pessoas estão nos setores em nível.
   Cite a chuva e o aviso oficial só se estiverem nos dados.
2. PASSOS: de 2 a 5 próximos passos, em ordem de prioridade. Use os itens pendentes do plano de contingência
   (plano_pendente), com as palavras do plano. Se houver escolas, unidades de saúde ou abrigos em risco, cite pelo nome
   o que for mais urgente. Se o plano estiver vazio, sugira passos gerais e curtos de Defesa Civil.

Regras: use só os dados abaixo; não invente números, nomes, ruas nem previsão; não diga que é alerta oficial;
não use markdown, emoji nem negrito.

Responda exatamente neste formato:
RESUMO: <texto>
PASSOS:
- <passo>
- <passo>
`;

const MODELO_CLOUDFLARE = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MODELO_GEMINI = "gemini-flash-lite-latest";
const MAX_RESUMO = 600;
const MAX_PASSO = 220;
const MAX_PASSOS = 5;

type Provedor = { nome: "cloudflare" | "gemini"; modelo: string };

function provedor(): Provedor | null {
  const escolhido = process.env.SARACURA_IA_MODELO || undefined;
  if (process.env.CLOUDFLARE_AI_ACCOUNT_ID && process.env.CLOUDFLARE_AI_TOKEN) {
    return { nome: "cloudflare", modelo: escolhido ?? MODELO_CLOUDFLARE };
  }
  if (process.env.GEMINI_API_KEY) return { nome: "gemini", modelo: escolhido ?? MODELO_GEMINI };
  return null;
}

export function iaConfigurada(): boolean {
  return provedor() !== null;
}

async function chamar(p: Provedor, prompt: string): Promise<string> {
  const sinal = AbortSignal.timeout(40_000);
  if (p.nome === "cloudflare") {
    const url = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_AI_ACCOUNT_ID}/ai/run/${p.modelo}`;
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_AI_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: prompt }], temperature: 0.2, max_tokens: 600 }),
      signal: sinal,
    });
    if (!r.ok) throw new Error(`Cloudflare ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = (await r.json()) as { result?: { response?: unknown } };
    return String(j.result?.response ?? "").trim();
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${p.modelo}:generateContent`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 600 },
    }),
    signal: sinal,
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = (await r.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (j.candidates?.[0]?.content?.parts ?? []).map((x) => x.text ?? "").join("").trim();
}

function limpa(s: string): string {
  return s.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
}

function corta(s: string, max: number): string {
  if (s.length <= max) return s;
  const parte = s.slice(0, max - 1);
  return `${parte.slice(0, parte.lastIndexOf(" ") > 0 ? parte.lastIndexOf(" ") : parte.length)}…`;
}

/** Separa RESUMO e PASSOS da resposta do modelo. Erro se não houver resumo. */
export function interpretar(texto: string): { resumo: string; passos: string[] } {
  const m = texto.match(/RESUMO\s*:\s*([\s\S]*?)(?:\n\s*PASSOS\s*:|$)/i);
  const resumo = m ? limpa(m[1]) : "";
  if (!resumo) throw new Error("resposta sem RESUMO");
  const p = texto.match(/PASSOS\s*:([\s\S]*)/i);
  const passos = (p?.[1] ?? "")
    .split("\n")
    .map((l) => limpa(l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "")))
    .filter(Boolean)
    .map((l) => corta(l, MAX_PASSO))
    .slice(0, MAX_PASSOS);
  return { resumo: corta(resumo, MAX_RESUMO), passos };
}

export async function gerarResumo(contexto: unknown) {
  const p = provedor();
  if (!p) throw new Error("IA não configurada");
  const texto = await chamar(p, `${INSTRUCOES}\nDADOS:\n${JSON.stringify(contexto)}`);
  return { ...interpretar(texto), modelo: p.modelo };
}
