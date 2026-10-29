# SEO e GEO (buscadores e assistentes de IA)

O que o site já entrega para ser encontrado e citado, e o que fazer ao publicar num domínio.

## O que está no código

| O quê | Onde | Observação |
|---|---|---|
| URL base | `SARACURA_SITE_URL` | define canônicas, sitemap, robots, llms.txt e imagem de compartilhamento. Precisa existir **no build** |
| Título, descrição, canônica, Open Graph e cartão do X | `pageMeta()` em `apps/web/src/lib/site.ts` | toda página pública nova deve usar |
| `/robots.txt` | `apps/web/src/app/robots.ts` | libera as páginas públicas para todos, cita os robôs de IA (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended…), bloqueia `/painel`, `/auth/`, `/api/` |
| `/sitemap.xml` | `apps/web/src/app/sitemap.ts` | páginas fixas, 27 estados e municípios com setor de risco; cache de 1 dia |
| `/llms.txt` | `apps/web/src/app/llms.txt/route.ts` | resumo em Markdown para IA: o que é, como citar, fontes, regra dos níveis, funcionalidades (vindas de `novidades.ts`) |
| Dados estruturados (JSON-LD) | `apps/web/src/components/json-ld.tsx` | Organization e WebSite com busca (todas as públicas), SoftwareApplication (para prefeituras/empresas), FAQPage (metodologia), BreadcrumbList e WebPage com o município (estado e município) |
| Nada logado no índice | `painel/layout.tsx`, páginas de `/entrar` e `/busca`, `next.config.ts` | meta `noindex` e cabeçalho `X-Robots-Tag: noindex, nofollow` em `/painel`, `/entrar`, `/auth`, `/api` |

Regra para página nova: pública usa `pageMeta({ title, description, path })` e entra no sitemap; logada fica sob `/painel` (herda o noindex).

## Checklist ao publicar no domínio

1. `SARACURA_SITE_URL=https://<domínio>` no ambiente de build e de execução; rebuild.
2. Conferir `/robots.txt`, `/sitemap.xml` e `/llms.txt` no domínio.
3. **Cloudflare:** em *Security → Bots / AI Crawl Control*, deixar os robôs de IA **permitidos** (contas novas vêm bloqueando por padrão) e desligar o *managed robots.txt* se ele bloquear IA. Sem isso o GEO não funciona.
4. Cache na Cloudflare: o padrão já respeita o `Cache-Control` do Next (estáticos em `/_next/static` com cache longo, HTML dinâmico sem cache). Não criar regra de "cache everything" que pegue `/painel` ou `/api`.
5. Google Search Console e **Bing Webmaster Tools** (a busca do ChatGPT e do Copilot usa o índice do Bing): verificar o domínio e enviar o sitemap.
6. Validar o JSON-LD no Rich Results Test do Google e rodar o PageSpeed Insights nas páginas de início, município e para prefeituras.
