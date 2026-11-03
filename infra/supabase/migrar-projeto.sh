#!/usr/bin/env bash
# Copia o banco do projeto Supabase atual para um projeto novo e aponta o Google Cloud para ele.
# Rode no Cloud Shell (já vem com gcloud, psql, node e docker), na raiz do repositório:
#   PROJECT_ID=meu-projeto bash infra/supabase/migrar-projeto.sh
# Pede as duas connection strings sem mostrar na tela (Supabase > Connect > Session pooler, porta 5432).
# O projeto antigo não é alterado: dá para voltar trocando os segredos de novo.
set -euo pipefail

: "${PROJECT_ID:?defina PROJECT_ID (o ID do projeto no Google Cloud)}"
REGION="${REGION:-southamerica-east1}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
# Arquivos ficam em ~/saracura-copia: se a cópia cair no meio, rodar de novo reaproveita o que já baixou
PASTA="${PASTA:-$HOME/saracura-copia}"
mkdir -p "$PASTA"

ler() { local v; read -rsp "$1: " v; echo >&2; printf '%s' "$v"; }
ANTIGO="$(ler 'Connection string do projeto ANTIGO')"
NOVO="$(ler 'Connection string do projeto NOVO')"

echo "1/4 Pausando os workers durante a cópia"
for j in saracura-ciclo saracura-cargas; do
  gcloud scheduler jobs pause "$j" --location "$REGION" --project "$PROJECT_ID" >/dev/null 2>&1 || true
done

echo "2/4 Copiando papéis, estrutura e dados do projeto antigo"
# --loglevel=error: o npm não repete o comando na tela (a connection string tem a senha)
# Até 3 tentativas por arquivo: o banco antigo derruba a conexão de vez em quando no meio da cópia
baixar() {
  local arq="$PASTA/$1"; shift
  [ -s "$arq" ] && { echo "  $(basename "$arq") já baixado"; return 0; }
  for t in 1 2 3; do
    local ok=0
    npx --loglevel=error -y supabase@latest db dump --db-url "$ANTIGO" -f "$arq.parcial" "$@" >"$arq.log" 2>&1 || ok=$?
    grep -v 'postgres\(ql\)\?://' "$arq.log" || true
    [ "$ok" -eq 0 ] && { mv "$arq.parcial" "$arq"; return 0; }
    echo "  tentativa $t falhou; nova tentativa em 20 s"; sleep 20
  done
  echo "Não consegui copiar $(basename "$arq") depois de 3 tentativas"; exit 1
}
baixar roles.sql --role-only
baixar schema.sql
# risk_areas (polígonos dos setores) derruba a conexão quando vai inteira: sai do dump e vem em lotes de 1.000
baixar data.sql --use-copy --data-only -x public.risk_areas
TOTAL="$(psql "$ANTIGO" -Atc 'select count(*) from public.risk_areas')"
echo "set session_replication_role = replica;" >"$PASTA/setores.sql"
for ((ini = 0; ini < TOTAL; ini += 1000)); do
  arq="$PASTA/setores-$ini.csv"
  echo "\\copy public.risk_areas from '$arq' csv" >>"$PASTA/setores.sql"
  [ -s "$arq" ] && continue
  for t in 1 2 3; do
    psql "$ANTIGO" -qc "\\copy (select * from public.risk_areas order by id offset $ini limit 1000) to '$arq.parcial' csv" \
      && { mv "$arq.parcial" "$arq"; break; }
    [ "$t" -eq 3 ] && { echo "Não consegui copiar os setores a partir do $ini"; exit 1; }
    echo "  lote $ini falhou; nova tentativa em 20 s"; sleep 20
  done
  echo "  setores: $((ini + 1000 < TOTAL ? ini + 1000 : TOTAL)) de $TOTAL"
done

echo "3/4 Gravando no projeto novo (tudo ou nada)"
# O dump zera o search_path e aí o "geom is distinct from" dos gatilhos não acha o operador do PostGIS
sed -i "s/set_config('search_path', '', false)/set_config('search_path', 'public, extensions', false)/" "$PASTA/schema.sql"
# Do dump de dados ficam só public e auth (usuários). storage, vault, realtime etc. são do próprio Supabase:
# o projeto novo já os tem e o usuário postgres não pode gravar neles (ex.: storage.buckets_vectors)
python3 - "$PASTA/data.sql" "$PASTA/dados.sql" <<'PY'
import re, sys
manter = {"public", "auth"}
pular = False
with open(sys.argv[1]) as ent, open(sys.argv[2], "w") as sai:
    for linha in ent:
        if pular:
            pular = linha.rstrip("\n") != "\\."
            continue
        m = re.match(r'COPY "([^"]+)"\.', linha)
        if m and m.group(1) not in manter:
            pular = True
            continue
        m = re.search(r"setval\('\"?([^\".']+)\"?\.", linha)
        if m and m.group(1) not in manter:
            continue
        sai.write(linha)
PY
psql --single-transaction --variable ON_ERROR_STOP=1 \
  --file "$PASTA/roles.sql" --file "$PASTA/schema.sql" \
  --command 'set session_replication_role = replica' \
  --file "$PASTA/dados.sql" --file "$PASTA/setores.sql" --dbname "$NOVO"

echo "4/4 Trocando os segredos no Google Cloud (Supabase > Project Settings > API do projeto NOVO)"
URL="$(ler 'URL do projeto novo (https://<ref>.supabase.co)')"
ANON="$(ler 'Chave anon (pública) do projeto novo')"
SERVICE="$(ler 'Chave service_role do projeto novo')"
add() { printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=- --project "$PROJECT_ID" >/dev/null; }
add saracura-database-url "$NOVO"
add saracura-supabase-url "$URL"
add saracura-supabase-anon-key "$ANON"
add saracura-supabase-service-role-key "$SERVICE"

echo "Publicando o site com o endereço novo"
PROJECT_ID="$PROJECT_ID" REGION="$REGION" bash "$RAIZ/infra/google/implantar.sh" site

for j in saracura-ciclo saracura-cargas; do
  gcloud scheduler jobs resume "$j" --location "$REGION" --project "$PROJECT_ID" >/dev/null
done
rm -rf "$PASTA"
echo "Pronto. Falta no painel do Supabase novo: Auth > URL Configuration (Site URL e redirects),"
echo "Auth > SMTP (Resend) e os modelos de e-mail, que não vão junto na cópia."
