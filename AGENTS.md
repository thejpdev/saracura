# Saracura: regras para quem trabalha no código (pessoas e IA)

## Mapa rápido (leia isto antes de abrir outros arquivos)

Copiloto de Defesa Civil: cruza chuva, rios e avisos com áreas de risco do município, mostra quem está exposto, aciona o plano de contingência e gera o relatório. Público grátis por município + painel logado pago (prefeituras e empresas).

| Onde | O quê |
|---|---|
| `apps/web/` | Next.js 16 (Cache Components; **leia `apps/web/AGENTS.md` antes de mexer**). Rotas públicas em `src/app/(site)/`, área logada em `src/app/painel/`, APIs em `src/app/api/`. Leituras do banco em `src/lib/data.ts` (público) e `src/lib/painel.ts` (logado) |
| `apps/worker/` | Python: coleta das fontes, validação, regras, avisos (`saracura_worker/`, CLI em `__main__.py`, testes em `tests/`) |
| `packages/core`, `packages/ui` | níveis de risco compartilhados; tokens CSS |
| `supabase/migrations/` | schema numerado (PostGIS, RLS, funções); a última migration é a de maior número |
| `infra/` | implantação: `google/implantar.sh` (Cloud Run para site e worker), `cloudflare/` (proxy do domínio saracura.app.br); ver `docs/hospedagem.md` |
| `docs/` | índice em `docs/README.md`; abra só o documento do assunto |

Comandos (na raiz): `npm install`, `npm run dev`, `npm run typecheck`, `npm run lint`, `npm run build`. Worker: `cd apps/worker && pytest`.

Economia de contexto: não leia `package-lock.json`, `node_modules/`, `docs/planejamento/` nem `docs/produto/visao-de-produto.md` a menos que a tarefa peça (são históricos). Para saber o que já existe, a lista de entregas é `apps/web/src/content/novidades.ts`.

## Novidades (página pública /novidades)

Toda funcionalidade importante ganha uma entrada em `apps/web/src/content/novidades.ts`, **no mesmo PR** que a entrega.

**Entra:** algo novo que o usuário vê ou usa: uma tela, um dado novo, um aviso, uma integração, uma mudança de regra que muda o resultado.
**Não entra:** correção pequena, ajuste visual, refatoração, dependência, mudança só interna.

Como escrever:

- **Só a verdade:** cada frase descreve algo que já está na `main` e funciona. Confira no código antes de escrever; não descreva plano, intenção ou o que "deveria" acontecer.

- **Topo da lista:** a entrada mais nova fica primeiro; a data é o dia em que chegou ao ar (AAAA-MM-DD).
- **Título:** o que a pessoa passa a poder fazer, em poucas palavras. Ex.: "Chuva prevista em milímetros".
- **Resumo:** 1 ou 2 frases que descrevem a função. Ex.: "A previsão do tempo passa a informar quantos milímetros de chuva são esperados em cada período."
- **Itens:** 2 a 5 detalhes concretos: o que aparece, onde, de que fonte, com que frequência, qual o limite.
- **Áreas:** onde aparece: `site` (público), `painel` (área logada), `dados` (fonte ou cálculo novo).
- **Tom:** profissional e descritivo. Diga o que a função faz, não o quanto ela é boa. Sem adjetivos de venda ("incrível", "poderoso"), sem nomes de tabela, função ou arquivo, sem siglas sem explicação na primeira vez. Um gestor público e um técnico devem entender a mesma frase.
- **Fonte de dado externo:** cite pelo nome e, quando houver, a licença (ex.: "ECMWF, CC BY 4.0").

## Outras regras do projeto

- Mapas só com OpenStreetMap/OpenFreeMap (sem serviço pago). O relevo 3D usa o modelo de elevação aberto Terrain Tiles (AWS Open Data).
- Âmbar, laranja e vermelho são reservados aos níveis de risco (atenção, alerta, alerta máximo); não use para outra coisa.
- Cores e tamanhos vêm dos tokens `--sr-*` (`apps/web/src/app/globals.css`); não escreva cor solta em componente ou página.
- Migrations novas em `supabase/migrations/`, com teste em `supabase/tests/10_smoke.sql`; quem aplica no banco é o responsável pelo projeto.
- Nunca leia, mostre ou registre o conteúdo de `.env` ou a `DATABASE_URL`.
- Diagnóstico do banco Supabase só por SQL (`pg_stat_statements`, `pg_stat_user_tables`, tamanhos). Não consulte os logs do Supabase (ferramentas `get_logs`/`query_logs`, Logs Explorer, API de analytics): cada leitura conta na cota de Log Query do plano grátis (100 GB/mês) e foi o que a estourou em novembro. Toda tabela que recebe dados automáticos precisa de prazo de retenção em `private.aplicar_retencao()`.
