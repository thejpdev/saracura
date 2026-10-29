# Visão de produto do Saracura

Documento de trabalho, 27/10/2026. Responde: o que importa de fato, para quem, o que é público e o que fica atrás do login,
quais páginas e funções faltam, quais dados temos e o que pôr na frente primeiro. **Histórico:** boa parte do backlog já foi entregue (ver `/novidades`); na escrita original nada estava implementado e
o backlog no fim é para o John escolher.

## 1. Resumo franco

1. **O dado não é o diferencial.** Chuva do CEMADEN, avisos do INMET e setores do SGB são públicos e gratuitos. Qualquer um pode
   baixar. O que ninguém entrega pronto, para município pequeno e médio, é **o cruzamento com a ação**: "choveu 80 mm em 72 h
   em cima de 12 setores com 3.400 pessoas; o plano manda acionar estes abrigos e estas pessoas; tudo ficou registrado".
2. **O produto vendável é o "do alerta ao relatório"**: decidir, agir e documentar. O mapa é vitrine, não produto. Quem paga
   paga pelo plano de contingência vivo, pelos alertas por área, pelo registro da ocorrência e pelo pacote do S2iD.
3. **Hoje o sistema mostra o mapa, mas o cruzamento central ainda não roda com dado real.** As tabelas `station_latest` e
   `area_metrics_now` estão vazias no banco, então nenhuma área tem chuva calculada. Isso é o primeiro conserto.
4. **A demo tem buracos que um comprador vai achar em 30 segundos**: Rio, São Paulo, Belo Horizonte, Recife, Vitória e
   Petrópolis aparecem sem nenhuma área de risco; a população do Censo está vazia nos 5.571 municípios; não há histórico
   (só 1,5 dia de leituras).
5. **A melhor jogada comercial**: página pública grátis e útil para todo município (atrai e prova), e o login vende o
   fluxo de trabalho para a Defesa Civil e o monitoramento de ativos para empresas. As duas pontas usam a mesma base.

## 2. O que é importante neste sistema

### A pergunta que o produto responde

> "Onde, agora e nas próximas horas, tem gente em perigo, e o que eu faço?"

Tudo que não ajuda a responder isso é secundário. Em ordem:

| # | Informação | Por que importa | Temos? |
|---|---|---|---|
| 1 | **Pessoas e domicílios em cada setor de risco** | É o número que move prefeito, imprensa e edital | Sim (SGB: 4,68 mi pessoas, 1,7 mi domicílios) |
| 2 | **Chuva acumulada sobre cada setor** (1 h, 24 h, 72 h) | Gatilho real de deslizamento e enxurrada | Coletada, mas o cálculo por área não está rodando |
| 3 | **Avisos oficiais vigentes** (INMET; depois Defesa Civil estadual) | Dá respaldo legal à decisão | Sim |
| 4 | **Previsão de chuva das próximas 24 a 72 h** | Transforma o sistema de "reativo" em "antecipa" | Não |
| 5 | **Nível dos rios × cota de alerta** | Inundação gradual, que mata menos mas destrói mais patrimônio | Parcial (1 estação ANA; cotas não) |
| 6 | **Quem e o que está exposto**: escolas, unidades de saúde, abrigos, vias | Responde "quem eu tiro primeiro, para onde eu levo" | Não (tabela `exposed_assets` existe, vazia) |
| 7 | **Histórico**: chuva passada, ocorrências, reconhecimentos | Calibra limiares e prova valor ("em 2024 choveu igual e caiu a encosta") | Não |
| 8 | **Frescor e fonte de cada número** | Confiança do técnico e proteção jurídica do gestor | Sim, já é um diferencial |

### Os diferenciais que valem dinheiro

1. **"A sua cidade já está aqui."** Os 5.570 municípios têm página pronta, sem implantação. Concorrentes locais
   (POA Clima, GeoRisco de Santo André, Sigra ABC) são feitos sob medida para uma cidade e custam caro.
2. **Do dado à ação.** Limiar por setor → nível → checklist do plano → responsável → registro. Isso cobre a lacuna
   entre o CEMADEN (que monitora) e o S2iD (que reconhece o desastre depois).
3. **Papelada pronta.** Relatório pós-evento e pacote de documentos para o S2iD, com mapa, fotos, pessoas afetadas e
   linha do tempo. É horas de trabalho poupadas no pior momento, e é fácil de provar numa demo.
4. **Todo número com fonte e hora**, e aviso quando a fonte para. O CEMADEN e o INMET não dizem quando estão atrasados.
5. **Áreas e sensores do próprio cliente.** A prefeitura corrige o SGB, desenha áreas novas e pluga os próprios
   pluviômetros. Isso aumenta o valor com o uso e torna a troca de fornecedor cara.
6. **A mesma base serve empresas.** Uma fábrica, uma rodovia ou uma rede de lojas a 500 m de um setor de risco muito
   alto, sob 90 mm em 24 h, é exatamente o mesmo cálculo.

### Concorrentes e referências

| Quem | O que faz | Onde o Saracura se diferencia |
|---|---|---|
| **CEMADEN** (federal) | Monitora 1.000+ municípios e manda alerta para a Defesa Civil | Não organiza a resposta municipal nem gera documentos. É fonte, não concorrente |
| **INMET avisos** | Aviso meteorológico por polígono | Não cruza com setor de risco nem com pessoas |
| **Defesa Civil Alerta** (cell broadcast) | Envia o alerta ao celular da população; 1.768 alertas em 2.779 municípios no 1º semestre de 2026 | É o canal de envio. O Saracura ajuda a **decidir** quando e para quem enviar e registra que enviou |
| **S2iD** | Pedido de reconhecimento federal de emergência | Sem API. O Saracura gera o pacote para o técnico enviar |
| **Climatempo SMAC** (StormGeo) | Alerta meteorológico para empresas, limiares por operação, módulo de sensores (mar/2026) | Foco em meteorologia; não traz setores de risco, pessoas e plano municipal. É o concorrente mais forte no lado empresa |
| **Pluvi.On** | Estação de baixo custo e alerta pontual | Hardware. Pode virar fonte plugável, não rival |
| **POA Clima, GeoRisco Santo André, Sigra ABC, SisDC (PR)** | Sistemas sob medida de uma cidade ou estado | Caros, únicos, sem escala. Provam que existe demanda e orçamento |
| **Cittua** | Plataforma de alertas com IA citada em Teresópolis | Pouca evidência pública de adoção; observar |
| **Jupiter, Continuuiti, Floodlight** (globais) | Risco climático físico de longo prazo por ativo, para bancos e seguradoras | Cenários de décadas, caros e em inglês. O Saracura é tempo real e Brasil |

**Leitura franca:** não existe hoje um produto nacional, barato e pronto para o município médio que vá do alerta ao
relatório. Esse é o espaço. O risco é ficar no meio: mapa bonito que o CEMADEN já faz de graça.

## 3. O que cada público espera

### Prefeitura e Defesa Civil

**Quem decide e quem usa:** o coordenador de Defesa Civil usa; o secretário ou o prefeito assina. Em cidade pequena, o
coordenador é uma ou duas pessoas sem TI.

- **Página inicial (logado):** uma faixa de status do município ("Atenção desde 14h12"), três números grandes
  (setores em alerta, pessoas expostas, ações pendentes), a lista "o que mudou desde a sua última visita" e o mapa.
  Primeira pergunta respondida: **o que eu faço agora?**
- **Controles que quer:** reconhecer um alerta, abrir ocorrência, marcar ação como feita, mudar limiar de um setor,
  ligar e desligar camadas, filtrar por bairro, imprimir e compartilhar boletim.
- **O que quer pesquisar:** "quais setores passaram de 50 mm em 72 h", "quantas pessoas no bairro X", "escolas em área
  de risco", "o que aconteceu na chuva de março", "estações paradas".
- **O que convence a comprar:** ver a própria cidade com dados certos, ver o relatório do S2iD saindo pronto, saber que
  cabe numa dispensa de licitação, e ouvir que outra Defesa Civil já usa.

### Empresa

**Quem:** gestor de risco, continuidade de negócio, operações, seguros, ESG. Setores com dor clara: energia e saneamento
(subestações, ETAs), logística e rodovias, mineração, construtoras, varejo com muitas lojas, seguradoras e bancos
(carteira de imóveis e crédito rural).

- **Página inicial:** "meus ativos" em lista e mapa, ordenados por risco agora. Quantos estão expostos, onde e até quando.
- **Controles:** importar planilha de endereços, agrupar ativos (região, tipo), escolher limiar por grupo, escolher quem
  recebe alerta e por qual canal (e-mail, WhatsApp, webhook), silenciar.
- **Pesquisa:** "ativos a menos de 1 km de setor muito alto", "ativos sob aviso do INMET hoje", "histórico de chuva extrema
  em cada ativo nos últimos 5 anos".
- **O que convence:** relatório de risco físico por ativo (para seguro, auditoria e conselho), API e integração com o
  sistema dela, alertas que chegam antes do problema. Decide mais rápido que governo e paga mais por ativo.
- **Aviso honesto:** a obrigação da CVM 193 (IFRS S2) virou facultativa em maio de 2026 (Resolução CVM 244). O motor de
  venda para empresa é perda operacional e seguro, não regulação.

### Investidor e banca de edital

- **Quer ver na primeira tela:** o tamanho do problema em números (5.570 municípios, 1.587 com setores de risco alto e
  muito alto mapeados, 4,68 milhões de pessoas nesses setores) e o produto funcionando com dado real, ao vivo.
- **Quer ouvir:** quem paga e quanto; quantos pilotos e cartas de interesse; custo de servir (baixo, dado público e
  infraestrutura pequena); por que ninguém fez antes; o que impede um grande de copiar (dados próprios do cliente,
  histórico de ocorrências, presença em contrato público).
- **O que ele procura no sistema:** uma métrica de impacto ("pessoas cobertas", "tempo entre alerta e ação"),
  confiabilidade das fontes medida, e um segundo mercado (empresas) além de governo.
- **Gatilhos regulatórios a citar:** Lei 12.608 e o Cadastro Nacional de municípios suscetíveis (Decreto 10.692/2021)
  obrigam mapeamento e plano de contingência; o TCE-SP cobrou planos de Defesa Civil no Comunicado SDG 13/2025;
  CPSI do Marco Legal das Startups permite contratar teste de solução inovadora sem licitação comum.

## 4. Público × login

Regra: **o público mostra a situação; o login mostra o que fazer e guarda o que foi feito.** Nada que identifique pessoa,
endereço de morador, contato ou decisão interna fica aberto.

| Funcionalidade | Público | Login (prefeitura) | Login (empresa) |
|---|---|---|---|
| Mapa do Brasil "agora" com avisos e chuva | ✅ | ✅ | ✅ |
| Página do município: setores, pessoas, chuva, avisos, fontes | ✅ | ✅ | ✅ |
| Página do setor de risco (dados do SGB, chuva, histórico) | ✅ resumida | ✅ completa | ✅ |
| Busca de município e endereço | ✅ | ✅ | ✅ |
| Status das fontes públicas | ✅ | ✅ | ✅ |
| Ranking "municípios sob mais pressão agora" | ✅ | ✅ | ✅ |
| Sala de situação com o que mudou e pendências | — | ✅ | — |
| Limiares e regras por setor | — | ✅ | ✅ por ativo |
| Ocorrências, linha do tempo, auditoria | — | ✅ | ✅ simplificado |
| Plano de contingência e checklist | — | ✅ | — |
| Contatos, equipes, notificações (e-mail, WhatsApp) | — | ✅ | ✅ |
| Áreas próprias, correção do SGB, sensores próprios | — | ✅ | ✅ sensores |
| Exposição detalhada (escolas, saúde, abrigos) | contagens | ✅ com lista | — |
| Meus ativos, importação, relatório por ativo | — | — | ✅ |
| Boletim e relatório PDF, pacote S2iD | boletim público opcional | ✅ | ✅ relatório de ativo |
| Copiloto IA | — | ✅ | ✅ |
| API e webhooks | — | ✅ | ✅ |

## 5. Páginas: o que existe e o que falta

**Existe hoje:** home (lista de municípios), página pública do município, sala de situação (mapa + painel lateral).
Não há login, busca, filtro, página de setor, histórico nem nenhuma tela de ação.

### Públicas

1. **Home "Brasil agora"** (substitui a lista). Mapa do país com avisos vigentes e municípios coloridos pelo nível;
   busca grande "digite seu município ou endereço"; três números nacionais (avisos vigentes, municípios sob aviso, pessoas em
   setores sob aviso); ranking dos 10 municípios sob mais pressão; chamada "sou Defesa Civil" e "sou empresa".
2. **Página do município** (melhorar): mapa pequeno, gráfico de chuva 72 h das estações, previsão, setores ordenados por
   pessoas, bairros, idade da setorização com alerta se for antiga, aviso honesto quando não há setor mapeado, botão
   "receber alertas deste município" (captura de contato) e "é da Defesa Civil daqui? ative o painel".
3. **Página do setor de risco** (nova): polígono, tipologia, grau, pessoas, domicílios, data da setorização, chuva sobre
   ele, estações próximas e seus dados. É indexável no Google e gera tráfego orgânico ("área de risco Rua X").
4. **Status das fontes** (nova): saúde e atraso de cada fonte nas últimas 24 h e 7 dias. Prova seriedade técnica.
5. **Metodologia e limites** (nova): como cada número é calculado, o que o sistema não é (não é alerta oficial).
6. **Para prefeituras / para empresas / preços** (nova): página comercial curta com o caminho de contratação.

### Atrás do login

7. **Entrar e convite** de usuários com papel (coordenador, técnico, leitura).
8. **Sala de situação** (evoluir a atual): filtros, lista de setores com chuva e nível, "o que mudou desde a última visita",
   pendências do plano, previsão.
9. **Setor (visão interna):** histórico de chuva × limiar, vistorias, fotos, ocorrências passadas, editar polígono e limiar.
10. **Ocorrências:** lista, abrir, linha do tempo, ações, encerrar. Base de tudo que é relatório.
11. **Plano de contingência:** checklist por nível, responsáveis, abrigos, contatos.
12. **Regras e alertas:** limiares por setor ou grupo, canais, quem recebe, teste de disparo.
13. **Relatórios:** boletim do dia, relatório pós-evento, pacote S2iD, exportar CSV e PDF.
14. **Configurações:** município(s), equipe, brasão, áreas próprias, sensores próprios.
15. **Empresa: Meus ativos:** importar planilha, lista e mapa, risco por ativo, relatório.
16. **Copiloto:** "resuma a situação", "quem está exposto no bairro X", "rascunhe o boletim".
17. **Admin interno (só você):** catálogo de fontes, execuções, clientes.

### Filtros que faltam (prioridade)

- Por **nível agora** (normal, atenção, alerta, máximo) e por **grau do setor** (alto, muito alto).
- Por **tipologia** (deslizamento, inundação, enxurrada, erosão, queda de blocos).
- Por **chuva**: acumulado 1 h, 24 h, 72 h acima de X mm.
- Por **pessoas expostas** (mínimo) e **idade da setorização**.
- Por **bairro** e por raio a partir de um ponto ou endereço.
- Por **UF e região** (página nacional e consórcios).
- Por **período** (histórico: "chuva de 12 a 15 de março").
- Camadas no mapa: setores, estações (com valor), avisos, previsão, escolas e saúde, ativos do cliente.

## 6. Dados: o que temos, o que dá para obter, o que falta

### Temos no banco (verificado em 27/10/2026)

| Dado | Volume | Observação |
|---|---|---|
| Municípios IBGE com polígono | 5.570 | **População 2022 vazia em todos** |
| Setores de risco SGB | 17.807 em 1.587 municípios | Só grau alto e muito alto (é o recorte do SGB). 4,68 mi pessoas. 22% anteriores a 2015 |
| Tipologias | Deslizamento 8.850, Inundação 5.785, Erosão 1.062, Enxurrada 674, Queda 534 | |
| Estações | 2.415 CEMADEN, 1 ANA | Leituras de 26/10 03h a 27/10 16h40 |
| Avisos INMET | 5 vigentes | Cobrem de 116 a 2.777 municípios cada |
| Histórico | ~1,5 dia | Não serve para calibrar nem para gráfico |

### Problemas de dado achados (consertar antes de qualquer demo)

1. **Cruzamento chuva × setor não está calculado.** `station_latest`, `station_rain_now` e `area_metrics_now` estão
   vazias. O worker chama `refresh_state()` depois da coleta, mas a coleta em produção não passou por ele ou ele falhou.
   Resultado: "maior chuva em 24 h" aparece "—" em todo lugar.
2. **Cidades grandes e o RJ quase inteiro sem setor.** Só 5 municípios do RJ têm setores. Rio, São Paulo, Belo Horizonte,
   Recife, Vitória e Petrópolis estão em zero. Essas cidades mapeiam com órgão próprio (GeoRio, IPT, DRM-RJ, Urbel) e o SGB
   não cobre. Precisa de fonte estadual/municipal ou de aviso claro na página.
3. **População vazia.** Sem ela, não dá "x% da população em área de risco", que é o número que mais impressiona.
4. **Frescor do INMET errado.** O aviso traz data futura (fim do aviso) e a fonte aparece "atrasada" com dado "de
   30/10". O frescor deve usar a hora de recebimento, não a vigência.
5. **ANA com uma estação só.** Precisa da lista de estações telemétricas por UF.
6. **31 setores perdidos na carga** (17.838 recebidos, 17.807 gravados). Verificar se é geometria inválida.

### Dá para obter (gratuito, por ordem de valor)

| Fonte | O que traz | Esforço |
|---|---|---|
| **IBGE Censo 2022** (API agregados e setores censitários) | População por município e por setor censitário; Favelas e Comunidades Urbanas | Baixo |
| **Previsão numérica aberta** (ECMWF Open Data, GFS/NOAA; Open-Meteo só com plano pago para uso comercial) | Chuva prevista 0 a 72 h por ponto | Médio |
| **INEP Censo Escolar** | Escolas com coordenadas e matrículas | Baixo |
| **CNES/DataSUS** | Unidades de saúde com coordenadas | Baixo |
| **OpenStreetMap** | Vias, pontes, abrigos possíveis, bairros | Médio |
| **CEMADEN PED** (API oficial, pedir token) | Histórico de chuva por estação | Baixo após o token |
| **ANA HidroWeb e telemetria por UF** | Nível de rio, vazão, histórico | Médio |
| **SGB SACE e cotas de alerta** | Cotas de atenção, alerta e inundação dos rios monitorados | Médio |
| **SGB cartas de suscetibilidade** | Suscetibilidade a inundação e movimento de massa (cobre mais municípios que a setorização) | Médio |
| **Atlas Digital de Desastres e dados abertos do S2iD** | Histórico de desastres e reconhecimentos por município desde 1991 | Médio |
| **Defesas Civis estaduais** (ex.: DRM-RJ, IPT-SP, Defesa Civil SC) | Setores onde o SGB não cobre, avisos estaduais | Alto, caso a caso |
| **Satélite de chuva** (GPM IMERG, NASA) | Chuva estimada onde não há estação | Médio |
| **Radar** (CEMADEN, REDEMET) | Chuva nas próximas 1 a 2 h | Alto |

### Não existe ou é pago

- **API do S2iD** (não existe; geramos o pacote).
- **Previsão de impacto pronta** ("esta chuva derruba esta encosta"): é nossa, começa com limiar e evolui com histórico.
- **Cadastro de moradores em área de risco**: é da prefeitura, entra só no login e sob LGPD.

## 7. O que falta para ficar vendável

1. **Dados certos na cidade do comprador** (seção 6). Uma demo com "—" ou com zero setores em capital perde a venda.
2. **Uma razão para logar.** Hoje tudo é público e não há ação. O login precisa trazer pelo menos: alerta por e-mail ou
   WhatsApp quando um setor muda de nível, ocorrência com linha do tempo e um relatório em PDF.
3. **Previsão.** "Vai chover 70 mm amanhã em cima destes setores" é o momento "uau" que nenhum painel público faz.
4. **Um caso real.** Uma Defesa Civil usando por 4 semanas e uma carta de interesse valem mais que qualquer tela.
5. **Preço simples.** Sugestão a validar: página pública grátis; plano municipal por faixa de população que caiba na
   dispensa (em torno de R$ 60 mil/ano); consórcio com desconto por município; empresa por número de ativos.
6. **Página comercial e material:** uma página "para prefeituras", um vídeo de 2 minutos e um PDF de uma página.

## 8. Backlog priorizado

Esforço: P = até 2 dias, M = até 1 semana, G = mais de 1 semana. Público: DC = Defesa Civil, EM = empresa, INV = investidor e banca.

### P0 · Base confiável (antes de mostrar a qualquer um)

| # | Item | Público | Esforço |
|---|---|---|---|
| 1 | Fazer o cálculo chuva × setor rodar com dado real (refresh de `station_latest` e `area_metrics_now`) e agendar o worker | todos | P |
| 2 | Carregar população do Censo 2022 por município | todos | P |
| 3 | Corrigir o frescor do INMET (usar hora de recebimento) | todos | P |
| 4 | Mostrar chuva das estações na página do município mesmo sem setor | todos | P |
| 5 | Aviso honesto nos municípios sem setorização ("o SGB não mapeou; a prefeitura pode cadastrar") | todos | P |
| 6 | Esconder graus baixo e médio, que o SGB não publica | todos | P |
| 7 | Começar a guardar histórico (agregado horário) e pedir token do CEMADEN PED | todos | P |

### P1 · O que faz vender (o MVP pago)

| # | Item | Público | Esforço |
|---|---|---|---|
| 8 | Home "Brasil agora" com busca, mapa nacional e ranking | INV, DC | M |
| 9 | Página do município 2.0: gráfico 72 h, setores ordenados, % da população, idade da setorização | DC, INV | M |
| 10 | Página pública do setor de risco | DC, INV | M |
| 11 | Filtros na sala: nível, grau, tipologia, chuva, pessoas, bairro | DC | M |
| 12 | Login e convite (Supabase Auth, organização, papéis) | DC, EM | M |
| 13 | Limiares por setor e alerta por e-mail quando muda de nível | DC, EM | M |
| 14 | Ocorrências com linha do tempo e registro de ações | DC | M |
| 15 | Relatório pós-evento em PDF | DC | M |
| 16 | Previsão de chuva 72 h por setor | todos | M |
| 17 | Página de status das fontes e de metodologia | INV, DC | P |
| 18 | Página "para prefeituras" com preço e caminho de contratação | DC, INV | P |

### P2 · Ampliar e prender o cliente

| # | Item | Público | Esforço |
|---|---|---|---|
| 19 | Escolas e unidades de saúde (INEP, CNES) e exposição por setor | DC | M |
| 20 | Plano de contingência com checklist por nível | DC | M |
| 21 | Meus ativos: importar planilha, risco por ativo, alerta | EM | G |
| 22 | WhatsApp como canal de alerta | DC, EM | M |
| 23 | Áreas próprias e edição do SGB | DC | G |
| 24 | Pacote de documentos para o S2iD | DC | G |
| 25 | Copiloto IA (resumo, boletim, perguntas) | DC, EM, INV | M |
| 26 | Nível de rio com cotas de alerta (ANA + SACE) | DC, EM | M |
| 27 | Histórico de desastres (Atlas e S2iD) por município | DC, INV | M |

### P3 · Depois

| # | Item | Público | Esforço |
|---|---|---|---|
| 28 | PWA de campo offline com foto e vistoria | DC | G |
| 29 | Sensores próprios do cliente como fonte | DC, EM | M |
| 30 | Fontes estaduais (DRM-RJ, IPT-SP) para cobrir capitais | DC | G |
| 31 | API pública e webhooks | EM | M |
| 32 | Painel de consórcio (vários municípios) | DC | M |
| 33 | Modelo de previsão de impacto treinado com histórico | todos | G |

## 9. Minha recomendação de ordem

1. **Semana 1:** P0 inteiro. Sem isso, nada do resto se sustenta numa demo.
2. **Semanas 2 e 3:** itens 8, 9, 10, 11, 16 e 17. É o "uau" público, que serve para investidor, edital e para atrair
   Defesas Civis sem precisar de login.
3. **Semanas 4 a 6:** itens 12, 13, 14 e 15. É o que a prefeitura paga.
4. **Em paralelo, fora do código:** escolher o município piloto e conversar com três Defesas Civis.
5. **Empresas** (item 21) só depois de um piloto municipal, a menos que apareça uma empresa interessada antes.

## Fontes consultadas

- Banco `saracura-br`, consultas de 27/10/2026.
- Climatempo, módulo de alertas automáticos do SMAC: https://cenarioenergia.com.br/2026/03/31/climatempo-lanca-modulo-de-alertas-automaticos-para-mitigar-riscos-em-operacoes-criticas-do-setor-de-energia/
- Defesa Civil Alerta, balanço do 1º semestre de 2026: https://teletime.com.br/20/07/2026/mg-sp-e-am-lideram-alertas-extremos-da-defesa-civil-no-primeiro-semestre/
- GeoRisco Santo André: https://www.dgabc.com.br/Noticia/4345088/santo-andre-comeca-producao-de-aplicativo-de-gestao-em-areas-de-risco
- POA Clima: https://prefeitura.poa.br/defesa-civil/poaclima
- Cittua em Teresópolis (UFJF): https://www2.ufjf.br/resiliencia/?p=4714
- Pluvi.On: https://startupi.com.br/?p=186507
- Continuuiti: https://yourstory.com/companies/continuuiti
- CVM 193 facultativa (Resolução CVM 244): https://www.mayerbrown.com/pt/insights/publications/2026/06/copy-of-cvm-torna-facultativa-a-divulgacao-de-reportes-financeiros-relacionados-a-sustentabilidade-ifrs-s1-e-s2-para-as-companhias-abertas
- Cadastro Nacional de municípios suscetíveis, Decreto 10.692/2021: https://www.bombeiros.pa.gov.br/wp-content/uploads/2025/05/DECRETO-FEDERAL-No-10.692_2021-–-CADASTRO-DE-MUNICIPIOS-SUSCETIVEIS-A-OCORRENCIAS-DE-DESLIZAMENTO-INUNDACOES-DE-GRANDE-IMPACTOS-E-CORRELATOS.pdf
- TCE-SP, Comunicado SDG 13/2025 sobre Defesa Civil: https://tce.sp.gov.br/sites/default/files/legislacao/COMUNICADO%20SDG%2013-2025%20-%20Defesa%20Civil_disponibilizado%20no%20dia%2021%20de%20fevereiro%20de%202025.pdf
