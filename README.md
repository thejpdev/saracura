# Saracura

**Copiloto de Defesa Civil para municípios brasileiros.** Cruza chuva, nível de rios e avisos meteorológicos oficiais com as áreas de risco de cada município, mostra quem está exposto, aciona o plano de contingência e gera o relatório do evento.

- Página pública: **https://saracura.app.br**
- Vídeo de apresentação: **https://youtu.be/Ga9aO5JQEpc**

## O problema

O Serviço Geológico do Brasil (SGB) mapeou milhares de setores de risco de deslizamento e inundação nos municípios brasileiros. Os dados para agir a tempo já existem e são públicos: pluviômetros do CEMADEN, avisos do INMET, nível dos rios da ANA, previsão de chuva do ECMWF. O problema é que estão espalhados em sistemas diferentes, com formatos diferentes, e a Defesa Civil de um município pequeno, muitas vezes com uma ou duas pessoas, não tem como acompanhar tudo isso ao mesmo tempo durante uma chuva forte.

Na prática, o coordenador descobre que um setor de risco passou do limite de chuva pelo telefone, monta a lista de quem avisar de cabeça e escreve o relatório do evento à mão, dias depois.

## A solução

O Saracura junta essas fontes num só lugar e faz o cruzamento automaticamente:

1. **Coleta** a cada poucos minutos as fontes públicas (CEMADEN, INMET, ANA, SGB, ECMWF, IBGE), valida, remove duplicatas e usa uma fonte reserva quando a principal cai.
2. **Cruza** a chuva acumulada e prevista e o nível dos rios com cada setor de risco do município, e calcula um nível (normal, atenção, alerta, alerta máximo) com o motivo explicado.
3. **Mostra quem está exposto**: escolas, unidades de saúde e abrigos dentro ou perto de cada setor em alerta.
4. **Aciona o plano**: a sala de situação lista o que fazer em cada nível, avisa a equipe por e-mail e notificação no celular, e registra a ocorrência com fotos.
5. **Gera o relatório** do evento pronto para imprimir ou salvar em PDF.

Tem duas partes:

- **Site público e gratuito**, com uma página por município, estado e setor de risco, situação "acontecendo agora", previsão, página El Niño e Kit 72 horas para a população.
- **Painel logado** (pago) para prefeituras e empresas: sala de situação, ocorrências, plano de contingência, alertas, locais, contatos e equipe.

### Exemplos

- Página de um município: https://saracura.app.br/ (busque, por exemplo, "Ubatuba") mostra o nível de cada setor de risco no mapa, a chuva das estações próximas e os avisos do INMET em vigor.
- O que está em alerta no país agora: https://saracura.app.br/agora
- De onde vem cada dado e com que frequência: https://saracura.app.br/fontes e https://saracura.app.br/metodologia
- Saúde da coleta em tempo real: https://saracura.app.br/status
- Tudo o que já foi entregue, por data: https://saracura.app.br/novidades

## Transparência: o que foi feito durante o hackathon

O Saracura começou **antes** do hackathon: o primeiro commit é de 27/10/2026. Este repositório traz o histórico completo e sem alterações, para que a organização veja exatamente o que existia antes e o que foi feito depois do início do evento (04/11/2026, 21h, horário de Brasília). Dos 104 commits de código (sem contar merges), 90 são anteriores e 14 foram feitos durante o hackathon, entre 11/11 e 13/11:

- **Previsão do tempo "Hoje e próximos dias"** na página dos municípios atendidos, com dados do INMET (Instituto Nacional de Meteorologia).
- **Kit 72 horas**: orientação de preparo para a família, com cartaz para imprimir.
- **Página El Niño**: cartões de impacto por região, busca, episódios em linha do tempo e botão de acesso na página de cada município.
- **Mapa do Brasil interativo**: clicar num ponto abre um balão com o botão "Ver município"; a rolagem do mouse aproxima o mapa.
- **App instalável (PWA) e notificações push** no celular e no computador, para moradores e equipes, com envio cifrado pelo padrão Web Push e teste de notificação no painel.
- **Comando de teste de entrega** no coletor, para conferir as notificações com quem as ativou na última hora.
- **"Acontecendo agora" no menu**, com filtro por nível de risco e paginação.
- **Banco de dados enxuto**: retenção ajustada para caber em cerca de 300 MB no plano grátis do Supabase.

Para conferir: `git log --no-merges --since=2026-11-05T00:00:00Z`.

## Como funciona por dentro

```
apps/
  web/        Next.js 16 (React): site público (src/app/(site)), painel logado (src/app/painel), APIs (src/app/api)
  worker/     Python: coleta das fontes, validação, motor de regras, avisos por e-mail e push
packages/
  core/       níveis de risco compartilhados
  ui/         tokens CSS do design
supabase/
  migrations/ schema versionado (Postgres + PostGIS, segurança por linha, funções)
  tests/      teste de fumaça SQL
infra/        implantação no Google Cloud Run, com a Cloudflare no domínio
docs/         documentação técnica (índice em docs/README.md)
```

- **Banco:** Supabase (Postgres com PostGIS para o cruzamento geográfico dos setores de risco).
- **Site:** Next.js 16, mapas com OpenStreetMap/OpenFreeMap e relevo 3D com Terrain Tiles (AWS Open Data). Nenhum serviço de mapa pago.
- **Coletor (worker):** Python 3.11+, roda em ciclo contínuo e grava só o que mudou.

## Como executar

### Requisitos

- Node.js 20.9 ou mais novo
- Python 3.11 ou mais novo
- Um projeto Supabase (o plano grátis basta) ou um Postgres 16 com PostGIS

### 1. Variáveis de ambiente

```bash
cp .env.example .env
```

Preencha pelo menos `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API) e `DATABASE_URL` (Project Settings → Database). Os demais campos (e-mail, push, resumo por IA, tokens de fontes) são opcionais e estão comentados no próprio `.env.example`.

### 2. Banco de dados

```bash
supabase link --project-ref <ref-do-seu-projeto>
supabase db push        # aplica as migrations de supabase/migrations
```

### 3. Coletor de dados (worker)

```bash
cd apps/worker
python -m venv .venv
source .venv/bin/activate          # no Windows: .venv\Scripts\activate
pip install -e ".[dev]"

saracura-worker sync-catalog                    # cadastra as fontes públicas
saracura-worker preview --source inmet-avisos   # testa uma fonte com dado real, sem gravar
saracura-worker cargas                          # carrega setores de risco e dados de base
saracura-worker loop                            # coleta contínua
```

### 4. Site e painel

Na raiz do repositório (usa npm workspaces):

```bash
npm install
npm run dev:web      # http://localhost:3000
```

`npm run dev` sobe o site e o coletor juntos (o atalho do coletor está escrito para Windows).

### Testes e verificações

```bash
npm run typecheck && npm run lint && npm run build
cd apps/worker && pytest
```

## Fontes de dados

Todas públicas: CEMADEN (pluviômetros), INMET (avisos e previsão), ANA (nível e vazão dos rios), SGB (setores de risco), ECMWF (chuva prevista, CC BY 4.0), IBGE e CNES (escolas e unidades de saúde) e Atlas Digital de Desastres. Detalhes em [docs/fontes.md](docs/fontes.md).

## Mais documentação

- [docs/README.md](docs/README.md): índice da documentação técnica
- [AGENTS.md](AGENTS.md): regras do projeto e mapa do código
- [docs/hospedagem.md](docs/hospedagem.md): implantação em produção
