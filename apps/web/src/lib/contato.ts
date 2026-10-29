/** Caixa que recebe o formulário de contato e aparece nas páginas de venda (Cloudflare Email Routing). */
export const CONTATO_EMAIL = "contato@saracura.app.br";

export type Assunto = "prefeitura" | "empresa" | "outro";

export const ASSUNTO_LABEL: Record<Assunto, string> = {
  prefeitura: "Prefeitura ou Defesa Civil",
  empresa: "Empresa",
  outro: "Outro assunto",
};

/** Assunto vindo da URL ou do formulário; qualquer outro valor vira "outro". */
export function parseAssunto(v: unknown): Assunto {
  return (Object.keys(ASSUNTO_LABEL) as Assunto[]).find((a) => a === v) ?? "outro";
}
