# 06 · Acessos, fontes configuráveis e escopo (piloto × produto)

## 1. O que preciso de acesso para construir

| Acesso | Para quê | Como configurar | Recomendação |
|---|---|---|---|
| **Conector Supabase** (MCP oficial, na lista de conectores do Claude) | Criar tabelas, rodar migrations, consultar dados, ver logs | claude.ai/customize/connectors → Supabase → entrar com a conta Supabase (OAuth). Vale para sessões novas. | **Sim.** Nenhuma senha passa pelo chat. Eu só mexo no projeto que você indicar, e só depois do seu "pode". |
| **Rede do ambiente de nuvem** | O ambiente atual bloqueia `*.supabase.co` e os sites do governo (CEMADEN, INMET, ANA, SGB, IBGE). Sem isso, não consigo rodar o worker nem testar a ingestão daqui. | Project settings → Cloud environment → *Add cloud environment* → Network access: "Full" ou "Limited" com os domínios abaixo. | **Sim.** O projeto hoje usa um ambiente padrão sem configurações. |
| **Variáveis de ambiente** | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (e depois `ANTHROPIC_API_KEY`, tokens do CEMADEN/ANA) | No mesmo diálogo do ambiente, como variáveis de ambiente. **Nunca colar chave no chat.** | Necessário para rodar o app e o worker aqui. |
| **Repositório GitHub `saracura`** | Versionar o código, abrir PRs para você revisar | Você cria o repo vazio no GitHub e me avisa; eu conecto daqui. No seu PC, clona dentro de `sistema/saracura`. | **Sim.** Mantém a sua organização de pastas e dá histórico, revisão e deploy. |

**Domínios para liberar (se escolher "Limited"):**
`*.supabase.co`, `api.supabase.com`, `resources.cemaden.gov.br`, `sws.cemaden.gov.br`, `apiprevmet3.inmet.gov.br`, `apitempo.inmet.gov.br`, `telemetriaws1.ana.gov.br`, `www.ana.gov.br`, `geoservicos.sgb.gov.br`, `servicodados.ibge.gov.br`, `api.anthropic.com`.

Sem nada disso eu ainda consigo escrever código, SQL e testes com dados de exemplo. Mas não consigo provar que funciona com dados reais.

## 2. Fontes adaptáveis: configuração, não código

As fontes **não ficam fixas no código**. Ficam num **catálogo de fontes** no banco, editável por uma tela de administração.

### Tabela `data_sources`

| Campo | Exemplo |
|---|---|
| `slug` | `cemaden-pluviometros-sp` |
| `kind` (tipo de conector) | `rest_json`, `wfs`, `cap_alerts`, `soap_xml`, `csv`, `manual_upload` |
| `endpoint` | URL com variáveis: `https://.../getJson2.php?uf={uf}` |
| `auth` | nenhuma · token · usuário/senha (referência a um segredo, nunca o valor) |
| `schedule` | a cada 10 min |
| `mapping` | JSON que diz qual campo é o quê: `{"station_id": "idestacao", "ts": "datahoraUltimovalor", "ts_format": "DD/MM/YY HH:mm", "tz": "America/Sao_Paulo", "value": "acc1hr", "unit": "mm"}` |
| `scope` | nacional · UF · municípios específicos · **um cliente** |
| `fallback_of` | fonte que esta substitui quando a principal cai |
| `enabled`, `owner_org_id` | ativa?, pública ou de um cliente |

### Como cada mudança é tratada

| Situação | O que se faz | Precisa de código? |
|---|---|---|
| Link mudou | Edita `endpoint` na tela de admin | Não |
| Campo renomeado no JSON | Edita `mapping` | Não |
| Fonte nova de um tipo conhecido (ex.: outro WFS, outra API JSON, pluviômetros da própria prefeitura) | Cadastra no catálogo e testa com o botão "pré-visualizar" | Não |
| Fonte com formato totalmente novo | Escreve um novo `kind` (um adaptador Python com o mesmo contrato) | Sim, uma vez; depois vira configuração |
| Fonte caiu | Monitor de saúde avisa, o sistema troca para o `fallback_of` e o painel mostra o selo de dado atrasado | Não |

**Diferencial de venda:** a prefeitura pode plugar **os próprios sensores** (pluviômetros, réguas de rio, estações geotécnicas) como fonte privada dela. Jaboatão, por exemplo, tem 32 pluviômetros próprios. Isso faz o produto se adaptar a quem já investiu em equipamento.

No MVP começamos com as 5 fontes testadas, todas já cadastradas no catálogo. O catálogo e o "pré-visualizar" entram desde o início; a tela de admin bonita vem depois.

## 3. Piloto × produto genérico

O ponto confuso: **o produto já nasce nacional; o piloto é sobre pessoas, não sobre dados.**

- **Dados: o Brasil inteiro desde o primeiro dia.** As fontes públicas são as mesmas para todos e coletar o país todo é barato (dados brutos por 90 dias cabem em poucos GB). As 17.838 áreas de risco do SGB são um arquivo pequeno.
- **Piloto: uma ou duas Defesas Civis reais** usando o sistema para calibrar regras, checklist e relatórios, e virar caso de sucesso com carta de interesse. O piloto não limita o produto.

### Genérico sem ficar genérico demais: "o seu município já está aqui"

O valor aparece quando a pessoa vê **a cidade dela**, não uma demo de cidade fictícia.

1. **Página automática por município** (`saracura.app/petropolis-rj`): mapa com as áreas de risco do SGB, pessoas expostas, chuva das últimas 72 h nas estações próximas, avisos ativos do INMET e a data da última setorização. Gerada para os 5.570 municípios, sem trabalho manual.
2. **Onboarding em 2 minutos:** o coordenador escolhe o município e o painel abre já populado. Ele só precisa ajustar o que é dele: contatos, checklist do plano de contingência, limiares, áreas próprias.
3. **O que é configurável** (por cliente): áreas de risco próprias, limiares, checklist, contatos e canais, sensores próprios, brasão nos relatórios.
4. **O que é fixo** (o produto): sala de situação, ocorrências, auditoria, relatórios, copiloto.

Isso resolve venda e demo ao mesmo tempo: o argumento passa a ser "olha a sua cidade agora", e a proposta comercial é "ative o plano e os alertas".

## 4. Próximos passos

**Você (quando puder; nada disso me bloqueia agora):**
1. Criar o ambiente de nuvem com rede liberada e as variáveis do Supabase.
2. Conectar o conector Supabase e criar o projeto novo na região São Paulo. **Me avise antes que eu toque nele.**
3. Criar o repositório vazio `saracura` no GitHub e me dizer o nome.
4. Registrar o domínio.

**Eu (começo já, sem tocar em banco):**
1. Esqueleto do monorepo em `sistema/saracura/` (Next + worker Python + `packages/core` + `packages/ui` + `supabase/migrations`).
2. Migrations SQL do modelo de dados, catálogo de fontes e RLS, prontas para aplicar quando você liberar.
3. Contrato de adaptador + os conectores `rest_json`, `wfs`, `cap_alerts` e `soap_xml`, com testes usando respostas reais salvas.
4. Tokens de design e primeira versão da sala de situação com dados de exemplo.
