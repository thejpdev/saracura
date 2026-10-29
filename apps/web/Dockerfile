# Imagem do site para o Google Cloud Run (ver docs/hospedagem.md). Construa a partir da RAIZ do repositório:
#   docker build -f apps/web/Dockerfile --build-arg SARACURA_SITE_URL=https://... .
# A imagem base vem do espelho do Docker Hub mantido pelo Google: no Cloud Build não esbarra no limite de downloads.
FROM mirror.gcr.io/library/node:22-slim AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/ui/package.json packages/ui/
RUN npm ci --no-audit --no-fund
COPY packages packages
COPY apps/web apps/web
# o endereço do site entra nas URLs de SEO na hora do build (sitemap, canônicas)
ARG SARACURA_SITE_URL
ENV SARACURA_SITE_URL=$SARACURA_SITE_URL
# URL e chave pública do Supabase também no build: as páginas pré-geradas leem o banco nessa hora (sem elas,
# saem com o aviso "Banco não configurado"). Ficam só neste estágio; a imagem final recebe as dela ao rodar.
ARG SUPABASE_URL
ARG SUPABASE_ANON_KEY
RUN npm run build -w web

FROM mirror.gcr.io/library/node:22-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 8080
CMD ["node", "apps/web/server.js"]
