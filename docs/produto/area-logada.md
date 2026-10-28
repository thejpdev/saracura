# Área logada: o que o cliente pagante recebe e como vamos construir

Atualizado em 27/10/2026. Complementa a [visão de produto](visao-de-produto.md) (itens 12 a 33 do backlog).

**Fases 2 e 3 entregues (migration 16):** o painel tem layout próprio (sem o menu do site). Em **Alertas** a equipe ajusta os limiares de chuva (1 h, 24 h e 72 h) de cada nível, separados para setores de risco muito alto, e escolhe se usa o aviso do INMET e a partir de qual nível a ocorrência abre sozinha. A cada coleta o worker calcula o nível de cada setor para cada cliente (`evaluate_org_levels`), registra os acontecimentos, põe os e-mails na fila e abre ou atualiza a ocorrência com o checklist do **Plano de contingência**. Os e-mails saem pelo Resend (`RESEND_API_KEY` no `.env`) para quem está em **Quem recebe os avisos**. A ocorrência tem linha do tempo, checklist com quem fez o quê e anotações. Falta desta fase: fotos nas ocorrências (precisa do Storage) e o sino de notificações ao vivo.

**Fase 1 entregue:** login (senha ou link por e-mail), convite e papéis da equipe, `/painel` com os municípios do cliente e a sala de situação em `/painel/sala`. Para ligar o login, siga [configurar-login.md](configurar-login.md).

## 1. Onde estamos

O painel público está pronto: home "Brasil agora", município, setor, sala de situação com filtros, fontes e metodologia.

Da área logada, **o banco já foi desenhado, mas nenhuma tela existe**. Hoje temos:

| Peça | Situação |
|---|---|
| Clientes e membros: `organizations`, `org_municipalities`, `memberships` com papéis `admin`, `coordenador`, `tecnico`, `leitura` | Tabelas e RLS prontas |
| Regras por cliente: `rules` (condição em JSON) e `org_area_level` (nível de cada setor para cada cliente, com o motivo) | Tabelas prontas. Motor de regras em `apps/worker/saracura_worker/rules.py`, testado, mas ainda não roda no ciclo do worker |
| Ocorrências: `incidents`, `incident_events` (linha do tempo), `incident_actions` | Tabelas prontas |
| Plano de contingência: `plan_checklists` (um checklist por nível) | Tabela pronta |
| Contatos e envios: `contacts` (canais e níveis que cada um recebe), `notifications` (fila) | Tabelas prontas, nenhum envio implementado |
| Auditoria: `audit_log` com gatilho em toda tabela de cliente | Pronta |
| Áreas próprias: `risk_areas.org_id` e `origem = 'propria'` | Coluna pronta, sem tela |
| Ativos expostos: `exposed_assets` (escola, saúde, abrigo, ponte, ativo de empresa) | Tabela pronta, vazia |
| Login | Não existe. `@supabase/ssr` já está instalado no web |

Ou seja, a maior parte do trabalho agora é de tela, do worker e de envio de mensagens, e não de modelagem.

## 2. O que o pagante vê

Toda a área logada fica em `/painel`. O público continua aberto.

### Prefeitura e Defesa Civil

1. **Início do painel.** Os municípios do cliente, o nível de cada um pelas regras dele, os setores que mudaram de nível nas últimas 24 h e a ocorrência aberta, se houver. É a tela que fica aberta na sala da Defesa Civil.
2. **Alertas por setor.** O cliente ajusta os limiares de chuva por setor ou por grupo de setores (por tipo de risco ou bairro). Começa com a referência nacional já preenchida, então funciona no primeiro dia. Quando um setor muda de nível, o sistema avisa as pessoas certas.
3. **Notificações.** Vão por e-mail e pelo próprio painel desde o início, com WhatsApp e SMS em seguida. Cada contato escolhe a partir de qual nível quer receber. O sistema evita repetir o mesmo alerta: só avisa quando o nível sobe, e manda um resumo quando ele cai.
4. **Ocorrências.** Uma ocorrência abre sozinha quando um setor chega a "alerta", ou à mão. Ela tem uma linha do tempo com o que aconteceu, quem fez o quê e quando, notas e fotos do campo.
5. **Plano de contingência vivo.** É um checklist por nível, com o responsável de cada item ("abrir abrigo X", "acionar sirene do bairro Y"). Quando a ocorrência sobe de nível, o checklist daquele nível aparece para ser cumprido e cada item marcado entra na linha do tempo.
6. **Relatório pronto.** Ao encerrar a ocorrência, o sistema gera um PDF com a linha do tempo, a chuva medida, os setores e o número de pessoas afetadas, as ações feitas e as fotos. Também gera um pacote com os campos do FIDE já preenchidos para o pedido de reconhecimento no S2iD. A Defesa Civil confere e envia; nós não enviamos ao S2iD.
7. **Suas áreas e sensores.** O cliente pode corrigir o desenho de um setor do SGB, desenhar ou importar áreas próprias (KML, GeoJSON ou Shapefile), cadastrar abrigos, escolas e postos de saúde, e ligar os próprios pluviômetros.
8. **Equipe.** O administrador convida pessoas por e-mail e define o papel de cada uma. Tudo fica registrado na auditoria.

### Empresas (seguro, energia, logística, varejo)

1. **Seus ativos no mapa.** O cliente importa uma planilha de endereços ou coordenadas, e o sistema localiza cada ativo.
2. **Alerta por ativo.** Avisa quando um ativo está a menos de X metros de um setor de risco e sob chuva forte, ou dentro de um aviso do INMET.
3. **Relatório de risco físico.** Mostra a exposição de cada ativo e o histórico de eventos perto dele, para seguradora, auditoria e conselho.

### O que fica fora

- Previsão de deslizamento: o Saracura mostra exposição e chuva medida, não prevê.
- Envio de alerta à população: isso é do Defesa Civil Alerta (cell broadcast). Nós avisamos a equipe da prefeitura.

## 3. Como implementar cada parte

### 3.1 Login e acesso

- **Telas:** `/entrar` (e-mail e senha, ou link mágico por e-mail), `/entrar/convite` (definir senha a partir do convite), `/painel` e o seletor de cliente quando a pessoa pertence a mais de um.
- **Técnica:** Supabase Auth com `@supabase/ssr`. O `proxy.ts` do Next 16 renova a sessão e manda quem não está logado de `/painel/*` para `/entrar`. As páginas do painel não usam o cache público: os dados vêm com o token da pessoa, e o RLS decide o que ela pode ver.
- **Banco:** já existe. Falta uma função `my_orgs()` e o convite: o admin chama uma rota do servidor que usa `auth.admin.inviteUserByEmail` com a chave de serviço e grava em `memberships`.
- **Cadastro de cliente:** no começo é feito por nós, com um script que cria a organização, liga os municípios e convida o primeiro admin. Prefeitura paga por empenho e nota, não por cartão, então não precisamos de checkout agora.

### 3.2 Alertas por setor

- **Telas:** `/painel/alertas` lista as regras em linguagem simples ("Deslizamento, grau muito alto: atenção com 30 mm em 24 h"). O editor tem campos de número, sem JSON, e mostra uma prévia de quantos setores mudariam de nível hoje com aquela regra.
- **Banco:** adicionar a `rules` um escopo (`areas uuid[]`, `tipologias text[]`, `graus risk_grade[]`), para aplicar a regra a um grupo. Ao criar o cliente, gravamos as regras padrão a partir da referência nacional.
- **Worker:** depois de `refresh_area_metrics`, um passo novo `evaluate_org_rules` lê as regras ativas, calcula o nível de cada setor do cliente com o `rules.py` que já existe e grava em `org_area_level`. Quando o nível muda, ele grava um evento e põe as mensagens na fila `notifications`. Isso roda em lote por cliente, com custo pequeno, porque são só os setores dos municípios dele.

### 3.3 Notificações

- **Fila:** a tabela `notifications` já existe. Um processo `saracura-worker notify` lê as pendentes, envia, marca como enviado ou falhou e tenta de novo com espera crescente.
- **Canais:** o e-mail já funciona. As outras opções estão em [3.3.1](#331-canais-de-alerta-opções-para-escolher), para escolhermos juntos.
- **Regras anti-ruído:** só avisa quando o nível sobe. Agrupa vários setores numa mensagem só ("12 setores em alerta em Petrópolis"). Espera 30 minutos antes de repetir o mesmo nível. "Alerta máximo" sempre vai, a qualquer hora.

#### 3.3.1 Canais de alerta: opções para escolher

Os valores são aproximados (outubro de 2026). O banco já está preparado para isso: `contacts.canais` aceita `email`, `whatsapp`, `sms` e `push`.

| Canal | Como chega | Custo | Esforço | A favor | Contra |
|---|---|---|---|---|---|
| **Sino no painel** | Contador e lista de avisos no topo do painel, ao vivo | Grátis | 2 dias | Simples; histórico do que foi avisado | Só vê quem está com o painel aberto |
| **Notificação no navegador (desktop e celular)** | Aviso do sistema (Windows, Mac, Android) mesmo com a aba fechada, via Web Push | Grátis | 3 a 4 dias | Sem custo por mensagem; clique abre o setor | No iPhone só funciona se a pessoa instalar o painel na tela inicial; cada aparelho autoriza uma vez |
| **WhatsApp** | Mensagem no número da pessoa, pela API oficial da Meta | Cerca de R$ 0,04 a 0,08 por mensagem de utilidade | 1 semana + aprovação da Meta (dias) | É onde a equipe da Defesa Civil já está; maior taxa de leitura | Exige empresa verificada e modelos de texto aprovados; custo por mensagem |
| **Telegram** | Mensagem de um robô do Saracura, para a pessoa ou para um grupo | Grátis | 2 dias | Sem custo; funciona bem em grupos de plantão | Menos gente usa no dia a dia |
| **SMS** | Torpedo no celular | Cerca de R$ 0,10 a 0,35 por mensagem (Twilio, Zenvia) | 2 a 3 dias | Chega sem internet, em área sem dados | Custo maior; texto curto, sem link confiável em alguns aparelhos |
| **Ligação automática** | O telefone toca e uma voz lê o aviso | Centavos por minuto (Twilio) | 3 dias | Acorda o plantonista de madrugada | Invasivo; só faz sentido para alerta máximo |
| **Teams, Slack ou webhook** | Mensagem num canal da empresa ou chamada para o sistema do cliente | Grátis | 1 a 2 dias | Bom para empresas e centros de operação | Pouco usado em prefeituras |
| **App próprio (lojas)** | Push nativo no iOS e Android | Grátis para enviar; conta de desenvolvedor | Semanas | Experiência completa no celular | Muito esforço agora; a notificação do navegador cobre quase tudo |

Fora da nossa alçada: o **Defesa Civil Alerta** (cell broadcast da Anatel) é disparado só pelo governo; podemos mostrar esses avisos, mas não enviá-los.

**Tudo configurável**, nas telas "Quem recebe os avisos" e "Alertas":

- **Por pessoa:** quais canais, quais níveis (atenção, alerta, alerta máximo), quais municípios ou setores, horário de silêncio (alerta máximo sempre passa) e se recebe a volta ao normal.
- **Por organização:** quais canais estão ligados (os pagos podem ter limite mensal) e quais canais valem para cada nível. Ex.: atenção só no painel e no e-mail; alerta máximo também no WhatsApp e no SMS.
- **Teste:** um botão "Enviar teste" em cada canal, para a pessoa confirmar que recebe.

**Sugestão de ordem:** sino e notificação no navegador primeiro (grátis, cobrem o escritório e o celular Android); depois o WhatsApp (o processo da Meta começa em paralelo); Telegram se algum cliente pedir; SMS e ligação só para alerta máximo.

### 3.4 Ocorrências e plano de contingência

- **Telas:** `/painel/ocorrencias` (lista), `/painel/ocorrencias/[id]` (linha do tempo, mapa dos setores envolvidos, checklist do nível atual, notas e fotos) e `/painel/plano` (editor do checklist por nível, com modelos prontos para começar).
- **Banco:** pronto. As fotos ficam no Supabase Storage, num bucket privado por cliente, com policy por `org_id`.
- **Worker:** quando um setor chega ao nível definido pelo cliente (padrão "alerta"), abre a ocorrência automática. O índice único já garante uma por município. Cada mudança de nível vira evento na linha do tempo, e o checklist do novo nível vira ações pendentes.
- **Celular:** a tela da ocorrência precisa funcionar bem no telefone, porque o técnico marca as ações em campo.

### 3.5 Relatório pós-evento e S2iD

- **Tela:** um botão "Gerar relatório" na ocorrência encerrada.
- **Técnica:** o PDF é gerado no servidor a partir de uma página HTML de impressão, com Playwright ou com a impressão do navegador. Ele junta a linha do tempo, os gráficos de chuva de `obs_hourly`, os setores, as pessoas e as fotos.
- **S2iD:** geramos um arquivo com os campos do FIDE (COBRADE, data, área afetada, pessoas afetadas, ações) e as evidências. O envio continua no S2iD, porque não há API pública.
- **Depende de histórico:** para isso o worker precisa ficar ligado o tempo todo (ver seção 5).

### 3.6 Áreas próprias, ativos e sensores

- **Áreas:** um editor de mapa com `maplibre-gl` e `terra-draw` para desenhar, mais importação de KML, GeoJSON e Shapefile. Corrigir um setor do SGB cria uma cópia `propria` do cliente e desativa a original só para ele. Isso exige uma coluna de exclusão por cliente, porque hoje `ativo` vale para todos.
- **Ativos:** importação de CSV com geocodificação. As bases públicas (INEP para escolas, CNES para saúde) podem ser carregadas para todos os municípios.
- **Sensores próprios:** `stations` ganha `org_id`. Os dados entram por uma API com chave por cliente ou por upload de CSV.

### 3.7 Empresas

- Reaproveita `exposed_assets` com `tipo = 'ativo_empresa'`. A função `exposure_in` já existe para cruzar com os setores.
- A regra por ativo usa a distância ao setor mais próximo, a chuva das estações próximas e o aviso do INMET sobre o ponto.
- O relatório é uma tabela por ativo, exportável em CSV e PDF.

## 4. Ordem de entrega

| Fase | Entrega | Por que nesta ordem | Esforço estimado |
|---|---|---|---|
| 1 | Login, convite, `/painel` com os municípios do cliente e cadastro de cliente por script | Sem isso nada do resto aparece | 1 semana |
| 2 | Alertas por setor com regras padrão e editáveis, worker avaliando, aviso no painel e por e-mail | É o que a prefeitura compra primeiro | 1,5 a 2 semanas |
| 3 | Ocorrência automática, linha do tempo, plano de contingência e fotos | Transforma alerta em ação, que é o diferencial | 2 semanas |
| 4 | Relatório pós-evento em PDF e pacote S2iD | Fecha o ciclo e justifica o contrato | 1 a 1,5 semana |
| 5 | Canais de alerta escolhidos em 3.3.1 (sino, navegador, WhatsApp, SMS...) | WhatsApp depende da aprovação da Meta, que corre em paralelo | 1 a 2 semanas |
| 6 | Áreas próprias, abrigos, escolas e sensores | Pedido típico do segundo mês de uso | 2 semanas |
| 7 | Módulo empresas | Segundo mercado; reaproveita quase tudo | 2 semanas |

Fases 1 a 4 formam o produto que dá para vender a uma prefeitura piloto, em cerca de 6 semanas.

## 5. Antes ou junto da fase 1

- **Worker sempre ligado num servidor.** Alertas e relatórios dependem de coleta contínua e de histórico. Um servidor pequeno (Fly.io, Railway ou uma VM) custa pouco e tira a dependência do PC ligado.
- **Domínio e e-mail de envio**, para que o convite e o alerta não caiam no spam.
- **Pedido de acesso à API PED do CEMADEN**, que é a fonte oficial, com coordenadas exatas das estações.
- **Processo da Meta para o WhatsApp**, que leva dias e pode começar já.

## 6. Decisões que dependem do John

1. Começar pela fase 1 agora, ou primeiro colocar o worker num servidor.
2. E-mail de envio: Resend (mais simples) ou Amazon SES (mais barato em volume).
3. Se já há uma prefeitura piloto em vista: o plano de contingência e os modelos de checklist ficam muito melhores feitos com uma Defesa Civil real.
