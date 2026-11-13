#!/usr/bin/env bash
# Implanta o Saracura no Google Cloud Run. Passo a passo completo: docs/hospedagem.md.
#
#   worker   dois Cloud Run Jobs com a mesma imagem, disparados pelo Cloud Scheduler:
#              saracura-ciclo   a cada 5 min   chuva, rios, avisos, previsão do INMET, e-mails de alerta, batida da /status
#              saracura-cargas  a cada hora    arquivos grandes, cada um só quando vence: chuva prevista (ECMWF),
#                                              escolas e unidades de saúde, histórico de desastres
#   site     o Next.js como serviço do Cloud Run (escala a zero quando ninguém acessa)
#
# Rode no Cloud Shell (já vem com gcloud e com o login feito), na raiz do repositório:
#   PROJECT_ID=meu-projeto bash infra/google/implantar.sh            # worker e site
#   PROJECT_ID=meu-projeto bash infra/google/implantar.sh worker     # só um dos dois
#   PROJECT_ID=meu-projeto bash infra/google/implantar.sh cd         # deploy automático a cada push na main
# Ou, no seu computador, com o gcloud instalado e logado: npm run deploy (lê PROJECT_ID e os segredos do .env).
# Pode rodar de novo quantas vezes quiser: cria o que falta e atualiza o resto (é assim que se publica versão nova).
set -euo pipefail

: "${PROJECT_ID:?defina PROJECT_ID (o ID do projeto no Google Cloud)}"
ALVO="${1:-tudo}"
REGION="${REGION:-southamerica-east1}"   # São Paulo: perto do banco (Supabase sa-east-1) e das fontes
SITE_URL="${SARACURA_SITE_URL:-https://saracura.app.br}"
EMAIL_FROM="${SARACURA_EMAIL_FROM:-Saracura <nao-responda@saracura.app.br>}"
CONTATO="${SARACURA_CONTATO:-contato@saracura.app.br}"
REPO=saracura
VERSAO="$(date -u +%Y%m%d-%H%M%S)"
REGISTRO="$REGION-docker.pkg.dev/$PROJECT_ID/$REPO"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
sa() { echo "saracura-$1@$PROJECT_ID.iam.gserviceaccount.com"; }

gcloud config set project "$PROJECT_ID" >/dev/null

echo "== APIs"
gcloud services enable run.googleapis.com cloudscheduler.googleapis.com artifactregistry.googleapis.com \
  cloudbuild.googleapis.com secretmanager.googleapis.com

echo "== Repositório de imagens (guarda as 3 versões mais novas de cada imagem: cabe nos 0,5 GB grátis)"
if ! gcloud artifacts repositories describe "$REPO" --location "$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$REPO" --repository-format docker --location "$REGION" \
    --description "Imagens do Saracura"
fi
cat > /tmp/saracura-limpeza.json <<'JSON'
[{"name": "manter-3", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 3}},
 {"name": "apagar-velhas", "action": {"type": "Delete"}, "condition": {"olderThan": "1d"}}]
JSON
gcloud artifacts repositories set-cleanup-policies "$REPO" --location "$REGION" \
  --policy /tmp/saracura-limpeza.json --no-dry-run >/dev/null

echo "== Contas de serviço (cada parte só lê os próprios segredos; o agendador só dispara os jobs)"
for nome in worker site agendador; do
  gcloud iam service-accounts describe "$(sa "$nome")" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "saracura-$nome" --display-name "Saracura: $nome"
done

# segredo <VARIÁVEL> <obrigatório: sim|nao> <conta de serviço>: pede o valor só na primeira vez, sem mostrar na tela,
# libera a leitura para a conta e acrescenta "VARIÁVEL=segredo:latest" em SEGREDOS.
segredo() {
  local nome="$1" id valor
  id="saracura-$(echo "$1" | tr 'A-Z_' 'a-z-')"
  if ! gcloud secrets describe "$id" >/dev/null 2>&1; then
    local doenv="SEGREDO_$nome"
    if [ -n "${!doenv:-}" ]; then  # o npm run deploy passa o valor do .env assim; nunca mostra na tela
      valor="${!doenv}"; echo "$nome: usando o valor do .env"
    else
      read -r -s -p "Valor de $nome (Enter para pular): " valor; echo
    fi
    if [ -z "$valor" ]; then
      if [ "$2" = sim ]; then echo "$nome é obrigatório"; exit 1; fi
      return 0
    fi
    # o valor não aparece na tela: confere o formato para não gravar outra coisa colada por engano
    case "$nome:$valor" in
      DATABASE_URL:postgres://*|DATABASE_URL:postgresql://*|SUPABASE_URL:https://*) ;;
      DATABASE_URL:*|SUPABASE_URL:*) echo "$nome não parece válido: DATABASE_URL começa com postgresql:// e SUPABASE_URL com https://"; exit 1 ;;
    esac
    printf '%s' "$valor" | gcloud secrets create "$id" --data-file=- --replication-policy automatic >/dev/null
  fi
  gcloud secrets add-iam-policy-binding "$id" --member "serviceAccount:$3" \
    --role roles/secretmanager.secretAccessor >/dev/null
  SEGREDOS="${SEGREDOS:+$SEGREDOS,}$nome=$id:latest"
}

# leitura_build <membro>: deixa uma conta de build ler a URL e a chave pública do Supabase (se a conta existir)
leitura_build() {
  local id
  for id in saracura-supabase-url saracura-supabase-anon-key; do
    gcloud secrets add-iam-policy-binding "$id" --member "$1" --role roles/secretmanager.secretAccessor \
      >/dev/null 2>&1 || true
  done
}

worker() {
  local imagem="$REGISTRO/worker:$VERSAO"
  SEGREDOS=""
  segredo DATABASE_URL sim "$(sa worker)"
  segredo RESEND_API_KEY nao "$(sa worker)"
  segredo CLOUDFLARE_AI_ACCOUNT_ID nao "$(sa worker)"
  segredo CLOUDFLARE_AI_TOKEN nao "$(sa worker)"
  segredo GEMINI_API_KEY nao "$(sa worker)"
  segredo CEMADEN_PED_TOKEN nao "$(sa worker)"
  segredo ANA_HIDROWEB_PASSWORD nao "$(sa worker)"
  segredo VAPID_PUBLIC_KEY nao "$(sa worker)"   # notificações push (npm run vapid); sem elas o envio fica desligado
  segredo VAPID_PRIVATE_KEY nao "$(sa worker)"

  echo "== Imagem do worker ($imagem)"
  gcloud builds submit "$RAIZ/apps/worker" --region "$REGION" --tag "$imagem"

  echo "== Jobs"
  # job <nome> <comando> <memória> <tempo-limite> <tentativas>
  job() {
    gcloud run jobs deploy "$1" --image "$imagem" --region "$REGION" --args "$2" \
      --cpu 1 --memory "$3" --task-timeout "$4" --max-retries "$5" --parallelism 1 --tasks 1 \
      --service-account "$(sa worker)" --set-secrets "$SEGREDOS" \
      --set-env-vars "^|^SARACURA_SITE_URL=$SITE_URL|SARACURA_EMAIL_FROM=$EMAIL_FROM"
    gcloud run jobs add-iam-policy-binding "$1" --region "$REGION" --member "serviceAccount:$(sa agendador)" \
      --role roles/run.invoker >/dev/null
  }
  # o ciclo termina antes do próximo começar (4 min de limite num agendamento de 5 em 5 min)
  job saracura-ciclo ciclo 512Mi 240s 1
  job saracura-cargas cargas 2Gi 3000s 0

  echo "== Agendamentos"
  # agenda <job> <cron>
  agenda() {
    local args=(--location "$REGION" --schedule "$2" --time-zone America/Sao_Paulo --http-method POST
      --uri "https://run.googleapis.com/v2/projects/$PROJECT_ID/locations/$REGION/jobs/$1:run"
      --oauth-service-account-email "$(sa agendador)" --attempt-deadline 60s)
    if gcloud scheduler jobs describe "$1" --location "$REGION" >/dev/null 2>&1; then
      gcloud scheduler jobs update http "$1" "${args[@]}"
    else
      gcloud scheduler jobs create http "$1" "${args[@]}"
    fi
  }
  agenda saracura-ciclo "*/5 * * * *"
  agenda saracura-cargas "17 * * * *"
}

site() {
  local imagem="$REGISTRO/site:$VERSAO"
  SEGREDOS=""
  segredo SUPABASE_URL sim "$(sa site)"
  segredo SUPABASE_ANON_KEY sim "$(sa site)"
  segredo SUPABASE_SERVICE_ROLE_KEY sim "$(sa site)"
  segredo RESEND_API_KEY nao "$(sa site)"
  segredo CLOUDFLARE_AI_ACCOUNT_ID nao "$(sa site)"  # botão "Gerar resumo agora" da ocorrência
  segredo CLOUDFLARE_AI_TOKEN nao "$(sa site)"
  segredo GEMINI_API_KEY nao "$(sa site)"
  segredo VAPID_PUBLIC_KEY nao "$(sa site)"  # o botão "Receber alertas" entrega a chave pública ao navegador

  # o build do site lê a URL e a chave pública do Supabase (as páginas pré-geradas consultam o banco)
  local numero
  numero="$(gcloud projects describe "$PROJECT_ID" --format 'value(projectNumber)')"
  leitura_build "serviceAccount:$numero-compute@developer.gserviceaccount.com"
  leitura_build "serviceAccount:$numero@cloudbuild.gserviceaccount.com"

  echo "== Imagem do site ($imagem)"
  gcloud builds submit "$RAIZ" --region "$REGION" --config "$RAIZ/infra/google/cloudbuild-site.yaml" \
    --substitutions "_IMAGEM=$imagem,_SITE_URL=$SITE_URL"

  echo "== Serviço"
  # até 4 instâncias: limita o gasto num pico de acessos (cada uma atende 80 pedidos ao mesmo tempo)
  gcloud run deploy saracura-site --image "$imagem" --region "$REGION" --allow-unauthenticated \
    --port 8080 --cpu 1 --memory 512Mi --concurrency 80 --min-instances 0 --max-instances 4 --cpu-boost \
    --service-account "$(sa site)" --set-secrets "$SEGREDOS" \
    --set-env-vars "^|^SARACURA_SITE_URL=$SITE_URL|SARACURA_CONTATO=$CONTATO"
  echo "Endereço do Cloud Run (é a ORIGEM do proxy da Cloudflare):"
  gcloud run services describe saracura-site --region "$REGION" --format 'value(status.url)'
}

# Deploy automático: dois gatilhos do Cloud Build na main (um para o site, outro para o worker), rodando com uma
# conta de serviço própria que só pode publicar imagem e trocar a versão do Cloud Run. Pede o repositório do GitHub
# já ligado ao Cloud Build (docs/hospedagem.md, "Deploy automático").
cd_main() {
  local deploy conexao="${CONEXAO:-github}" repo
  deploy="$(sa deploy)"
  gcloud iam service-accounts describe "$deploy" >/dev/null 2>&1 ||
    gcloud iam service-accounts create saracura-deploy --display-name "Saracura: deploy automático"
  # conta recém-criada leva alguns segundos para valer em todo o IAM: tenta de novo antes de desistir
  tentar() { local i; for i in 1 2 3 4 5 6; do "$@" >/dev/null 2>&1 && return 0; sleep 10; done; "$@" >/dev/null; }
  for papel in roles/run.developer roles/artifactregistry.writer roles/logging.logWriter; do
    tentar gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$deploy" --role "$papel" \
      --condition None
  done
  for nome in site worker; do  # o deploy publica o Cloud Run "como" a conta do site e a do worker
    tentar gcloud iam service-accounts add-iam-policy-binding "$(sa "$nome")" --member "serviceAccount:$deploy" \
      --role roles/iam.serviceAccountUser
  done

  tentar gcloud secrets add-iam-policy-binding saracura-supabase-url --member "serviceAccount:$deploy" \
    --role roles/secretmanager.secretAccessor
  tentar gcloud secrets add-iam-policy-binding saracura-supabase-anon-key --member "serviceAccount:$deploy" \
    --role roles/secretmanager.secretAccessor

  repo="$(gcloud builds repositories list --connection "$conexao" --region "$REGION" --format 'value(name)' 2>/dev/null | head -1)"
  if [ -z "$repo" ]; then
    echo "Nenhum repositório ligado na conexão '$conexao' em $REGION."
    echo "Ligue o GitHub no console (Cloud Build → Repositórios → 2ª geração) e rode este comando de novo."
    exit 1
  fi
  repo="projects/$PROJECT_ID/locations/$REGION/connections/$conexao/repositories/$repo"

  # gatilho <nome> <arquivo> <arquivos que disparam>
  gatilho() {
    gcloud builds triggers describe "$1" --region "$REGION" >/dev/null 2>&1 &&
      gcloud builds triggers delete "$1" --region "$REGION" --quiet
    gcloud builds triggers create github --name "$1" --region "$REGION" --repository "$repo" \
      --branch-pattern '^main$' --build-config "$2" --included-files "$3" \
      --service-account "projects/$PROJECT_ID/serviceAccounts/$deploy"
  }
  echo "== Gatilhos"
  gatilho saracura-site-main infra/google/cd-site.yaml 'apps/web/**,packages/**,package.json,package-lock.json'
  gatilho saracura-worker-main infra/google/cd-worker.yaml 'apps/worker/**'
}

case "$ALVO" in
  worker) worker ;;
  site) site ;;
  tudo) worker; site ;;
  cd) cd_main; echo; echo "Pronto: cada push na main que mexer no site ou no worker publica sozinho."; exit 0 ;;
  *) echo "uso: implantar.sh [worker|site|tudo|cd]"; exit 1 ;;
esac

echo
echo "Pronto. Para rodar o ciclo agora e ver o log:"
echo "  gcloud run jobs execute saracura-ciclo --region $REGION --wait"
echo "  gcloud logging read 'resource.type=cloud_run_job' --limit 50 --freshness 1h"
