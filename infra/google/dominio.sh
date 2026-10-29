#!/usr/bin/env bash
# Liga o domínio ao site no Cloud Run (mapeamento de domínio do Cloud Run, sem proxy). Passo a passo: docs/hospedagem.md.
#
# Rode no Cloud Shell, na raiz do repositório, depois do implantar.sh:
#   PROJECT_ID=meu-projeto bash infra/google/dominio.sh
# No fim ele mostra os registros DNS para criar na Cloudflare. Pode rodar de novo: só mostra o que já existe.
set -euo pipefail

: "${PROJECT_ID:?defina PROJECT_ID (o ID do projeto no Google Cloud)}"
REGION="${REGION:-southamerica-east1}"
DOMINIO="${DOMINIO:-saracura.app.br}"
gcloud config set project "$PROJECT_ID" >/dev/null

echo "== Propriedade do domínio"
if ! gcloud domains list-user-verified --format 'value(id)' | grep -qx "$DOMINIO"; then
  echo "O Google ainda não sabe que $DOMINIO é seu. Vai abrir um link do Search Console:"
  echo "  escolha 'Domínio', copie o registro TXT, crie na Cloudflare (DNS → Add record → TXT, nome @),"
  echo "  volte ao Search Console, clique em Verificar e rode este script de novo."
  gcloud domains verify "$DOMINIO"
  exit 0
fi

echo "== Mapeamentos ($DOMINIO e www.$DOMINIO → saracura-site)"
for d in "$DOMINIO" "www.$DOMINIO"; do
  if ! gcloud beta run domain-mappings describe --domain "$d" --region "$REGION" >/dev/null 2>&1; then
    gcloud beta run domain-mappings create --service saracura-site --domain "$d" --region "$REGION"
  fi
done

echo
echo "== Crie estes registros na Cloudflare (DNS → Add record), com a nuvem CINZA (DNS only):"
for d in "$DOMINIO" "www.$DOMINIO"; do
  gcloud beta run domain-mappings describe --domain "$d" --region "$REGION" --format json |
    python3 -c '
import json, sys
for r in json.load(sys.stdin).get("status", {}).get("resourceRecords", []):
    print("  %-6s nome: %-10s conteúdo: %s" % (r["type"], r.get("name") or "@", r["rrdata"]))'
done
echo
echo "O certificado HTTPS sai sozinho em 15 min a algumas horas depois que o DNS propagar. Para acompanhar:"
echo "  gcloud beta run domain-mappings describe --domain $DOMINIO --region $REGION --format 'value(status.conditions)'"
