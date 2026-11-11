# Hospedagem

O site e o worker rodam no **Google Cloud Run**, em São Paulo (`southamerica-east1`), perto do banco no Supabase
(`sa-east-1`) e das fontes. O domínio é **saracura.app.br**, com o DNS na **Cloudflare**.

```
navegador ──► saracura.app.br (Cloudflare) ──► proxy na Cloudflare ──► Cloud Run: saracura-site ──► Supabase
Cloud Scheduler ──► Cloud Run Jobs: saracura-ciclo (5 min) e saracura-cargas (1 h) ──► fontes públicas e Supabase
```

| Parte | Onde | Arquivos |
|---|---|---|
| Site (Next.js) | serviço `saracura-site` no Cloud Run, até 4 instâncias, desliga quando não há acesso | `apps/web/Dockerfile`, `infra/google/cloudbuild-site.yaml` |
| Coleta de tempo real | job `saracura-ciclo`, a cada 5 min (`saracura-worker ciclo`) | `apps/worker/Dockerfile` |
| Cargas pesadas (ECMWF, escolas e saúde, Atlas) | job `saracura-cargas`, de hora em hora (`saracura-worker cargas`); cada carga só baixa quando venceu | mesma imagem |
| Domínio | Worker `saracura-proxy` na Cloudflare, que repassa ao Cloud Run | `infra/cloudflare/` |
| Implantação | um script para tudo, que pode rodar de novo | `infra/google/implantar.sh` |

**Por que o site não roda direto na Cloudflare:** testamos o adaptador oficial (OpenNext). O pacote cabe no plano
grátis, mas no runtime da Cloudflare todas as páginas travam por causa do Cache Components do Next 16, que o próprio
Next avisa não garantir ali. Só as rotas de API funcionaram. Vale testar de novo quando o adaptador avançar.

## Passo a passo (uma vez)

### 1. Projeto no Google Cloud

1. Entre em <https://console.cloud.google.com> com a conta que tem os créditos.
2. No seletor de projeto (topo), clique em **Novo projeto**, dê o nome `saracura` e anote o **ID do projeto**
   (por exemplo `saracura-123456`).
3. **Faturamento:** menu ☰ → *Faturamento* → vincule o projeto à conta de faturamento que tem os créditos.
4. **Alerta de gasto:** em *Faturamento* → *Orçamentos e alertas* → *Criar orçamento*, escolha o projeto,
   valor de R$ 50 por mês e alertas em 50%, 90% e 100%. Ele só avisa e não desliga nada, mas evita surpresa.

### 2. Valores que o script vai pedir

Pegue antes, no Supabase (*Project Settings*):

| Pergunta | Onde achar |
|---|---|
| `DATABASE_URL` | *Database* → *Connection string* → **Session pooler** (porta 5432). Não use a "Direct connection": ela só tem IPv6, e o Cloud Run sai por IPv4 |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | *API* |
| `RESEND_API_KEY` | painel do Resend (pode pular: aí os e-mails de alerta e o formulário de contato do site não saem) |
| `CLOUDFLARE_AI_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN` | Cloudflare Workers AI, plano grátis: Account ID do painel e um token de API com a permissão "Workers AI: Read". Liga o resumo da situação por IA nas ocorrências; pode pular |
| `GEMINI_API_KEY` | Alternativa à Cloudflare para o resumo por IA (Google AI Studio). Só é usada quando a Cloudflare não está configurada; pode pular |
| `CEMADEN_PED_TOKEN`, `ANA_HIDROWEB_PASSWORD` | só se já tiver; Enter pula |

O script pede cada valor **uma vez**, sem mostrar na tela, e guarda no Secret Manager do Google. Nas próximas vezes
ele reaproveita. Para trocar um valor depois:
`printf '%s' 'NOVO' | gcloud secrets versions add saracura-database-url --data-file=-`
e rode o script de novo.

### 3. Rodar o script no Cloud Shell

1. No console, clique no ícone **>_** (*Ativar o Cloud Shell*), no canto de cima. Ele já vem com `gcloud`, `git` e
   o login feito.
2. Baixe o repositório. Como ele é privado, use um token do GitHub: em github.com → *Settings* → *Developer settings*
   → *Personal access tokens* → *Fine-grained*, crie um com acesso de leitura (*Contents: Read*) só a este repositório.
   ```bash
   git clone https://<seu-usuario>:<token>@github.com/zeta-byte-inovacao/saracura.git
   cd saracura
   ```
3. Rode, trocando o ID do projeto e o domínio:
   ```bash
   PROJECT_ID=saracura-123456 bash infra/google/implantar.sh
   ```
   Na primeira vez ele ativa as APIs (o Google pode pedir confirmação), cria as contas de serviço e os segredos,
   gera as duas imagens (a do site leva alguns minutos), cria os jobs, os agendamentos e o serviço do site.
   No fim mostra o **endereço do Cloud Run** (`https://saracura-site-...run.app`). Anote: ele é a origem do passo 5.

   **Do seu computador, sem o Cloud Shell:** instale o [Google Cloud CLI](https://cloud.google.com/sdk/docs/install)
   e rode `gcloud auth login` uma vez. No Windows, também precisa do Git para Windows, que traz o Git Bash. Depois,
   ponha `GOOGLE_CLOUD_PROJECT=<id do projeto>` no `.env` e rode `npm run deploy`. Para publicar só uma parte, use
   `npm run deploy -- worker` ou `npm run deploy -- site`. O script cria no Secret Manager só os segredos que ainda
   não existem, com os valores do `.env`, e não mostra nenhum deles. Um segredo que já existe não muda. O `.env`
   local costuma ter `SARACURA_SITE_URL=http://localhost`, então esse valor não vai para o deploy. Para o domínio de
   produção, use `DEPLOY_SARACURA_SITE_URL`.
4. Confira o worker:
   ```bash
   gcloud run jobs execute saracura-ciclo --region southamerica-east1 --wait
   gcloud logging read 'resource.type=cloud_run_job' --limit 50 --freshness 1h
   ```
   Abra o endereço do Cloud Run + `/status`: a batida do worker deve aparecer com poucos minutos.

Se o build falhar com *permission denied* ao enviar a imagem, dê à conta de build o papel de gravar imagens:
*IAM* → conta `NÚMERO-compute@developer.gserviceaccount.com` → adicionar o papel *Artifact Registry Writer*.

### 4. Domínio na Cloudflare

1. Em <https://dash.cloudflare.com>, *Add a domain* → `saracura.app.br`, plano **Free**. No Registro.br, troque os
   servidores DNS pelos dois que a Cloudflare mostrar e espere a ativação.
2. *SSL/TLS* → modo **Full (strict)**.

### 5. Ligar o domínio ao site

O Cloud Run só responde pelo endereço `*.run.app`. O mapeamento de domínio do próprio Cloud Run **não existe em São
Paulo** (o Google responde "Creating domain mappings is not allowed in southamerica-east1"), e o plano grátis da
Cloudflare não troca o cabeçalho Host. Por isso um Worker pequeno na Cloudflare (`infra/cloudflare/proxy.js`) recebe
o domínio e repassa cada pedido ao Cloud Run.

Pelo painel, sem instalar nada:

1. *Workers & Pages* → *Create* → *Start with Hello World* → nome `saracura-proxy` → *Deploy*.
2. *Edit code*: apague o exemplo, cole o conteúdo de `infra/cloudflare/proxy.js` e clique em *Deploy*.
3. *Settings* → *Variables and Secrets* → *Add* (tipo Text): `ORIGEM` = o endereço do Cloud Run do passo 3.
4. *Settings* → *Domains & Routes* → *Add* → *Custom domain* → `saracura.app.br`; repita para `www.saracura.app.br`.
   Se já houver um registro DNS com esse nome, apague-o antes em *DNS*. A Cloudflare cria o registro e o certificado.

(Pela linha de comando, o equivalente é preencher `ORIGEM` em `infra/cloudflare/wrangler.jsonc` e rodar
`npx wrangler deploy` dentro de `infra/cloudflare`.)

O plano grátis dos Workers aceita 100 mil pedidos por dia; o pago (US$ 5 por mês) aceita 10 milhões por mês.
**Quando houver clientes pagando:** o Load Balancer do Google (cerca de US$ 18 por mês) é a forma de produção
recomendada pelo Google, com certificado e CDN próprios, e dispensa o proxy.

### 6. Ajustes no Supabase e no Resend

- Supabase → *Authentication* → *URL Configuration*: **Site URL** = `https://saracura.app.br` e, em
  *Redirect URLs*, `https://saracura.app.br/**`. Sem isso o link de login do e-mail volta para o lugar errado.
- Resend: o domínio do remetente (`SARACURA_EMAIL_FROM`, hoje `nao-responda@saracura.app.br`) precisa
  estar verificado. Para enviar por um endereço do `saracura.app.br`, verifique esse domínio no Resend e rode o
  `implantar.sh` com `SARACURA_EMAIL_FROM="Saracura <nao-responda@saracura.app.br>"`.
- Monitor externo: aponte para `https://saracura.app.br/api/status` (ver [monitoramento.md](monitoramento.md)).

### 7. Deploy automático (uma vez)

Depois disto, cada merge na `main` publica sozinho: mexeu em `apps/web/` ou `packages/`, o site; mexeu em
`apps/worker/`, o worker. Leva de 3 a 6 minutos. Mudanças só em `docs/` ou `infra/` não publicam nada.

1. Console → *Cloud Build* → *Repositórios* → aba **2ª geração** → *Criar conexão de host*: provedor **GitHub**,
   região `southamerica-east1`, nome **`github`**. Autorize e instale o app do Cloud Build na organização
   `zeta-byte-inovacao` (só neste repositório).
2. Ainda em *Repositórios*, *Vincular repositório* → escolha `zeta-byte-inovacao/saracura`.
3. No Cloud Shell, na pasta `saracura`:
   ```bash
   PROJECT_ID=saracura-123456 bash infra/google/implantar.sh cd
   ```
   Ele cria a conta `saracura-deploy` (só pode publicar imagem e trocar a versão do Cloud Run) e os gatilhos
   `saracura-site-main` e `saracura-worker-main`.

Para acompanhar: *Cloud Build* → *Histórico*. Se um build falhar, o que está no ar continua como estava.
O deploy automático só troca a imagem: segredos, memória e agendamentos novos continuam pelo `implantar.sh`.

## Rede, IPs e CORS

- **CORS:** não precisa configurar. O navegador só fala com o domínio do site e com a API do Supabase (que aceita a
  chave pública de qualquer origem e é protegida pela RLS). O worker não recebe pedidos de ninguém, só faz conexões
  de saída.
- **IPs:** o Cloud Run não tem IP de saída fixo. Por isso *não* ligue as "Network restrictions" do banco no Supabase:
  o worker e o site perderiam acesso. IP fixo exige Cloud NAT, que é pago. Fica para a revisão de segurança.
- **Domínio original e IP de quem acessa **: o proxy manda `X-Forwarded-Host`, `X-Forwarded-Proto` e
  `X-Forwarded-For`. O Next usa o primeiro para conferir a origem das Server Actions e montar os links de login.
- **Endereço `run.app`:** o site também responde direto por ele. Fechar isso (por exemplo,
  com um cabeçalho secreto que só o proxy envia) entra na revisão de segurança.

## Atualizar, pausar, ver logs

- **Publicar versão nova:** é automático a cada merge na `main` (passo 7). Para publicar à mão, ou depois de mudar
  segredos e limites: no Cloud Shell, `cd saracura && git pull` e rode o mesmo comando do passo 3
  (`... implantar.sh worker` ou `... implantar.sh site` para só uma parte).
- **Pausar a coleta:** `gcloud scheduler jobs pause saracura-ciclo --location southamerica-east1` (e `resume` para voltar).
- **Logs:** console → *Cloud Run* → *Jobs* ou *Serviços* → *Registros*. Ficam guardados 30 dias.
- **Rodar uma carga agora:** `gcloud run jobs execute saracura-cargas --region southamerica-east1`.

## Custos e limites

O plano grátis do Cloud Run é por conta de faturamento, por mês: 180 mil vCPU-segundos, 360 mil GiB-segundos e
2 milhões de pedidos. O Cloud Scheduler dá 3 agendamentos grátis (usamos 2).

- **Ciclo:** 8.640 execuções por mês. Com 1 vCPU e cerca de 20 s por execução, dá uns 170 mil vCPU-segundos, no
  limite do grátis. Se as execuções demorarem mais, o excedente custa alguns dólares e sai dos créditos.
  Confira o tempo real em *Cloud Run* → *Jobs* → *saracura-ciclo* depois do primeiro dia.
- **Cargas:** 720 execuções por mês; quase todas terminam em segundos porque nada venceu.
- **Site:** cobra só enquanto atende. A primeira visita depois de um tempo parado leva alguns segundos a mais
  (a instância liga). Para evitar, `--min-instances 1`, que fica ligado o tempo todo e passa do grátis.
- **Imagens:** 0,5 GB grátis no Artifact Registry. O repositório guarda só as 3 versões mais novas de cada imagem.
- **Builds:** 2.500 minutos grátis por mês no Cloud Build.
- **Proxy na Cloudflare:** o plano grátis aceita 100 mil pedidos por dia, contando página e arquivo. Num pico de
  acessos (um dia de desastre) isso pode faltar; o plano pago dos Workers (US$ 5 por mês) resolve.

### Supabase (plano grátis)

- **Tamanho do banco (limite 500 MB):** fica em torno de 300 MB e não cresce, porque cada série tem prazo:
  leituras brutas das janelas de chuva do CEMADEN 6 h, demais leituras brutas 8 dias, chuva por hora 4 dias,
  rio por hora 35 dias, chuva por dia 90 dias, registro das coletas 30 dias, eventos públicos 7 dias. O worker
  aplica a retenção de hora em hora. Acima de 400 MB o `/api/status` responde 503 (`banco_cheio`) e o monitor
  externo avisa. Apagar linhas não devolve espaço ao disco: depois de mudar uma retenção, rode `vacuum full` na
  tabela (comandos no topo da migration 37).
- **Log Query (limite 100 GB por mês):** conta os GB de log **lidos**, não gravados. O site e o worker nunca leem
  log. Quem lê: as telas do painel do Supabase (página inicial do projeto com os gráficos de pedidos, *Logs*,
  *Reports*, *Query Performance*, *Advisors*), que reconsultam sozinhas enquanto a aba fica aberta, e qualquer
  ferramenta ou assistente de IA que consulte logs pela API. Não deixe essas telas abertas e, para diagnosticar o
  banco, use SQL (`pg_stat_statements`, `pg_stat_user_tables`) no SQL Editor, que não conta como Log Query.
  Estourar essa cota não deixa o banco lento nem fora do ar; o Supabase manda um aviso por e-mail.
- **Disco e processador (instância Nano):** o que pesa é a rodada do worker (cerca de 20 s de banco a cada 5 min).
  Veja em *Database* → *Query Performance* só quando precisar, ou com `pg_stat_statements` pelo SQL.

## Desenvolvimento local

Nada muda: `npm run dev` sobe o site e o `saracura-worker loop`, que faz o ciclo e as cargas a cada 30 s.
