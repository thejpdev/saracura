# Imagem do worker para o Google Cloud Run Jobs (ver docs/operacao/hospedagem.md).
# O mesmo contêiner roda os dois agendamentos; o comando muda no job: "ciclo" (a cada 5 min) ou "cargas" (a cada hora).
# A imagem base vem do espelho do Docker Hub mantido pelo Google: no Cloud Build não esbarra no limite de downloads.
FROM mirror.gcr.io/library/python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
COPY pyproject.toml ./
COPY saracura_worker ./saracura_worker
RUN pip install . && useradd --create-home --uid 10001 saracura

# sem root: o processo só precisa de rede e das variáveis de ambiente (DATABASE_URL e RESEND_API_KEY vêm do Secret Manager)
USER saracura
ENTRYPOINT ["saracura-worker"]
CMD ["ciclo"]
