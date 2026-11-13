import type { MetadataRoute } from "next";
import { absUrl } from "@/lib/site";

/** Área logada, login e rotas internas: fora de qualquer índice. As páginas de login também levam noindex. */
const PRIVADO = ["/painel", "/auth/", "/api/", "/offline"];

/**
 * Robôs de busca e de assistentes de IA, citados um a um para deixar explícito que são bem-vindos nas
 * páginas públicas (um robô com bloco próprio ignora o bloco "*", por isso o bloqueio se repete).
 */
const ROBOS_IA = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "meta-externalagent",
  "Amazonbot",
  "CCBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVADO },
      { userAgent: ROBOS_IA, allow: "/", disallow: PRIVADO },
    ],
    sitemap: absUrl("/sitemap.xml"),
    host: absUrl("/"),
  };
}
