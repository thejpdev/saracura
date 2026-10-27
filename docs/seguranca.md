# Segurança, RLS e LGPD

Como o Saracura protege os dados, quem pode ver e fazer o quê, e o que conferir antes de cada release.

## 1. Chaves e credenciais

| Chave | Onde pode ficar | Pode ir para o navegador? | O que permite |
|---|---|---|---|
| `SUPABASE_URL` | front e back | Sim | Endereço da API |
| `SUPABASE_ANON_KEY` (publishable) | front e back | **Sim**, é pública por desenho | Só o que as policies de RLS liberam para `anon` ou para o usuário logado |
| `SUPABASE_SERVICE_ROLE_KEY` (secret) | **só servidor** (worker, server actions) | **Nunca** | Ignora o RLS: lê e grava tudo |
| `DATABASE_URL` (senha do banco) | **só worker / CI de migrations** | **Nunca** | Acesso total ao Postgres, inclusive DDL |
| Tokens de fontes (`CEMADEN_PED_TOKEN`...) | só worker | Nunca | Acesso às APIs externas |

Regras:
- A segurança **não** depende de esconder a anon key. Depende do RLS. Por isso **toda tabela tem RLS ligado** (migration 6), inclusive as públicas.
- Segredos ficam em variáveis de ambiente (ambiente de nuvem do Claude, Vercel, host do worker). Nunca em código, nunca no chat, nunca no banco.
- `.env` está no `.gitignore`. O repositório tem só o `.env.example`, sem valores.
- O banco **recusa** guardar segredo de fonte: `data_sources.auth` só aceita `secret_ref`, o nome da variável (constraint `auth_no_secret_value`).
- Rotacionar a service role key e a senha do banco se alguma vazar (Supabase → Settings → API / Database).

## 2. Papéis

| Papel | Quem é | Pode |
|---|---|---|
| `anon` | Visitante sem login (página pública do município) | Ler dados públicos: municípios, estações, avisos, métricas por área, setores do SGB, saúde das fontes públicas |
| `authenticated` + `leitura` | Gestor, prefeito, observador | Ler tudo da própria organização |
| `tecnico` | Equipe de campo | + concluir ações das ocorrências (foto, nota) |
| `coordenador` | Coordenação da Defesa Civil | + criar e editar áreas próprias, regras, checklist, contatos, ocorrências |
| `admin` | Responsável da organização no cliente | + membros, fontes privadas, auditoria |
| `service_role` | Worker e servidor | Tudo (ignora RLS). Só no servidor. |

O papel vem da tabela `memberships` (usuário × organização). Um usuário pode estar em várias organizações com papéis diferentes. As funções `is_member(org)` e `has_role(org, papéis)` são `security definer`, com `search_path` fixo, para não haver recursão de RLS nem sequestro de `search_path`.

## 3. Matriz de RLS

| Tabela | anon | membro (leitura) | técnico | coordenador | admin | Escrita pelo worker |
|---|---|---|---|---|---|---|
| municipalities, variables, stations, station_latest, external_alerts, area_metrics_now | ler | ler | ler | ler | ler | sim |
| observations, obs_hourly | — | ler | ler | ler | ler | sim |
| risk_areas, exposed_assets (base pública, `org_id` nulo) | ler | ler | ler | ler | ler | sim |
| risk_areas, exposed_assets (próprias, `org_id` do cliente) | — | ler | ler | criar/editar/apagar | criar/editar/apagar | — |
| data_sources / source_runs públicas | ler | ler | ler | ler | ler | sim |
| data_sources privadas da org | — | ler | ler | ler | criar/editar | sim |
| organizations | — | ler a própria | ler | ler | editar | — |
| memberships | — | ler os da org | ler | ler | gerenciar | — |
| rules, plan_checklists, contacts | — | ler | ler | gerenciar | gerenciar | — |
| incidents | — | ler | ler | abrir/editar | abrir/editar | abrir automática |
| incident_actions | — | ler | concluir | concluir | concluir | criar |
| incident_events | — | ler + nota própria | ler + nota | ler + nota | ler + nota | sim |
| org_area_level, notifications | — | ler | ler | ler | ler | sim |
| audit_log | — | — | — | — | ler | (trigger) |

Uma organização **nunca** vê dado de outra. Isso é testado em `supabase/tests/10_smoke.sql`: um usuário de outra organização tenta ler e gravar regras alheias e é bloqueado.

## 4. Views e funções

- Views (`source_health`, `station_rain_now`) usam `security_invoker = true`: respeitam o RLS de quem consulta. Sem isso, uma view no Postgres roda com o dono e vaza dados.
- Funções de consulta (`exposure_in`, `municipality_snapshot`, `risk_area_features`...) são `security invoker`: o copiloto IA e o painel só enxergam o que o usuário enxerga.
- Apenas `is_member`, `has_role` e `audit_trigger` são `security definer`, todas com `search_path` fixo e **no schema `private`**, que a API (PostgREST) não expõe. Ninguém consegue chamá-las por `/rest/v1/rpc/...`; as policies continuam usando-as normalmente.
- Todas as funções têm `search_path` fixo (`public, extensions`), para que ninguém troque uma tabela ou função por outra de mesmo nome em outro schema.
- **Partições de `observations`** (uma por mês) também ficam no schema público. Cada uma tem RLS ligado **sem policy**: consultar a partição direto não retorna nada, a leitura passa sempre pela tabela mãe, que tem a policy. `ensure_observation_partitions()` já cria as partições novas assim.
- O painel web (`apps/web`) usa **só a anon key**, no servidor, e só lê. Nenhuma tela pública grava no banco.
- O copiloto IA **não executa SQL livre**. Ele só chama funções aprovadas, com a sessão do usuário.

## 5. Auditoria

Toda inserção, alteração ou exclusão em `risk_areas`, `exposed_assets`, `rules`, `incidents`, `incident_actions`, `plan_checklists`, `contacts`, `memberships` e `data_sources` grava em `audit_log`: quem, quando, o que e os valores antes e depois. A trilha só é legível pelo `admin` da organização e ninguém grava nela diretamente. Isso responde à pergunta "quem mudou o limiar às 3h da manhã?" e sustenta o relatório para órgãos de controle.

## 6. LGPD

- **Dados pessoais tratados:** nome, e-mail e telefone de usuários e contatos de alerta, e fotos de campo (que podem mostrar pessoas e casas).
- **Não tratamos** dados de moradores individualmente. A exposição usa contagens agregadas (pessoas por setor, do SGB/IBGE).
- **Base legal:** execução de política pública / obrigação legal (Defesa Civil, Lei 12.608/2012) para o cliente público, e contrato para o cliente empresa. O cliente é o **controlador**, o Saracura é o **operador**. Isso precisa constar no contrato e num termo de tratamento.
- **Localização:** banco em São Paulo (`sa-east-1`).
- **Retenção:** observações brutas por 90 dias, agregados permanentes, auditoria por 5 anos (a definir em contrato). Contatos são removidos quando a organização os apagar.
- **Direitos do titular:** usuário pode pedir exportação e exclusão. Excluir o usuário em `auth.users` cascateia `memberships`. A auditoria guarda só o id.
- **Fotos de campo:** bucket privado no Storage, com URLs assinadas de curta duração (a implementar no app de campo).

## 7. Checklist antes de cada release

- [ ] Toda tabela nova com `enable row level security` e policies explícitas
- [ ] Teste de RLS cobrindo a tabela nova em `10_smoke.sql`
- [ ] Views novas com `security_invoker = true`
- [ ] Funções `security definer` só quando inevitável, sempre com `set search_path`
- [ ] `get_advisors` (segurança e performance) sem alertas novos
- [ ] Nenhuma chave `service_role` em código de cliente (`grep -r SERVICE_ROLE apps/web`)
- [ ] Dependências sem vulnerabilidade crítica (`pnpm audit`, `pip-audit`)

## 8. Estado atual no Supabase (27/10/2026, projeto `saracura-br`, São Paulo)

Security Advisor depois das migrations 1 a 9: **nenhum erro e nenhum aviso**. Restam só avisos informativos de "RLS ligado sem policy" nas partições de `observations`, o que é intencional (ver seção 4).

Performance Advisor: ficam dois pontos conhecidos para tratar quando houver uso real.
- `rules`, `plan_checklists` e `contacts` têm duas policies de leitura (`member_read` e `coord_write`, que é `for all`). Isso é correto, mas um pouco mais lento. A correção é dividir `coord_write` em insert, update e delete, o que exige remover a policy. O Supabase pede confirmação para isso, então deve ser feita pelo SQL Editor.
- Chaves estrangeiras sem índice próprio: só importam com volume. Criar os índices quando as telas que filtram por elas existirem.

## 9. Ainda a fazer

- Habilitar MFA para `admin` e `coordenador` (Supabase Auth).
- Rate limit nas rotas do copiloto IA.
- Política de backup e PITR quando houver o primeiro contrato.
- Teste de invasão simples antes do piloto (OWASP Top 10 no painel).
