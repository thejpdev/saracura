/**
 * Novidades do Saracura (página pública /novidades). A mais nova fica no topo.
 *
 * Como escrever (vale para pessoas e para IA; ver AGENTS.md na raiz):
 * - Uma entrada por funcionalidade importante, no mesmo PR que a entrega.
 * - Só o que existe e funciona na main: confira cada frase no código antes de publicar.
 * - Título: o que a pessoa passa a poder fazer, em poucas palavras ("Chuva prevista em milímetros").
 * - Resumo: 1 ou 2 frases que descrevem a função, sem adjetivo de venda e sem jargão de código.
 * - Itens: de 2 a 5 detalhes concretos (o que aparece, onde, de que fonte, com que frequência).
 * - Área: onde a mudança aparece. Correção pequena, ajuste visual e mudança interna não entram.
 */
export type Area = "site" | "painel" | "dados";

export type Novidade = {
  /** AAAA-MM-DD, dia em que chegou ao ar */
  data: string;
  /** identificador curto e único, vira a âncora (#chuva-prevista-mm) */
  id: string;
  titulo: string;
  resumo: string;
  itens: string[];
  areas: Area[];
};

export const AREA: Record<Area, string> = {
  site: "Site público",
  painel: "Painel",
  dados: "Dados",
};

export const NOVIDADES: Novidade[] = [
  {
    data: "2026-11-13",
    id: "alertas-no-aparelho",
    titulo: "Alertas no celular e app instalável",
    resumo:
      "O Saracura pode ser instalado como app no celular e no computador e envia notificações no aparelho: para moradores, quando o município entra em alerta; para a equipe do painel, com os avisos que cada pessoa escolhe.",
    itens: [
      "Botão “Receber alertas” na página de cada município: avisa quando a cidade entra em alerta ou alerta máximo, no máximo uma vez por nível a cada 6 horas, sem cadastro e sem pedir nome ou contato. Tocar de novo cancela.",
      "No painel, a tela “Notificações no aparelho” deixa cada pessoa escolher, em cada aparelho, os avisos que recebe (mudança de nível do município, rio acima da cota, ocorrência aberta e volta ao normal) e o nível mínimo, desativar ou remover aparelhos.",
      "O painel mostra quantos aparelhos de moradores seguem os alertas de cada município da equipe.",
      "Instalação pelo Chrome, Edge e Android; no iPhone, pelo botão Compartilhar e “Adicionar à Tela de Início” (as notificações no iPhone exigem o app instalado, iOS 16.4 ou mais novo).",
      "Sem internet, o app mostra a tela “sem conexão” com os telefones de emergência e os Kits 72 horas já abertos no aparelho. Chuva, avisos e níveis nunca aparecem de memória: vêm sempre da rede.",
    ],
    areas: ["site", "painel"],
  },
  {
    data: "2026-11-13",
    id: "el-nino",
    titulo: "El Niño: intensidade agora e histórico da cidade",
    resumo:
      "A página El Niño mostra a intensidade do fenômeno no último trimestre, o que ele costuma mudar em cada região do Brasil e quantos desastres cada município registrou nos anos de El Niño forte, comparados com os outros anos.",
    itens: [
      "Medidor do índice ONI (Oceanic Niño Index) da NOAA, agência dos Estados Unidos para oceano e atmosfera (domínio público), com os últimos 12 trimestres. A NOAA publica uma vez por mês e o Saracura confere toda semana.",
      "Mapa por estado com o efeito mais comum segundo o CPTEC/INPE: mais chuva no Sul, menos chuva no Norte e no norte do Nordeste, mais calor no Sudeste e no Centro-Oeste.",
      "Busca “minha cidade em anos de El Niño”: registros de enchente, enxurrada, deslizamento, estiagem e seca do Atlas Digital de Desastres (Ministério da Integração) desde 1991, por ano, nos episódios fortes e fora deles.",
      "No painel, o cartão “Temporada El Niño” compara o município com os episódios de 2015–2016 e 2023–2024 e traz a lista de preparação com atalhos para alertas, plano, abrigos, contatos e campanha.",
    ],
    areas: ["site", "painel", "dados"],
  },
  {
    data: "2026-11-13",
    id: "kit-72-horas",
    titulo: "Kit 72 horas e cartaz com QR code",
    resumo:
      "Cada município ganha uma página pública com a lista do kit de emergência para 3 dias, os itens dos riscos da cidade, os abrigos e o cadastro de alertas por SMS. No painel, a equipe gera o cartaz da campanha com QR code para essa página.",
    itens: [
      "Lista para marcar o que já tem em casa; as marcações ficam só no aparelho da pessoa. Versão para imprimir com caixinhas em branco.",
      "Itens extras para enchente, deslizamento e seca, escolhidos pelo mapeamento do Serviço Geológico do Brasil e pelo histórico de desastres do município, com os sinais de perigo de cada risco.",
      "A equipe escolhe em “Material de campanha” quais abrigos cadastrados aparecem na página pública (nome, endereço, vagas e mapa do OpenStreetMap). Só admin e coordenador mudam a lista.",
      "O cartaz em A4 é montado no navegador, com o brasão enviado na hora (não fica guardado), a lista essencial, os abrigos, o SMS 40199 e o QR code; sai pela impressora ou como PDF. O QR code também pode ser baixado em PNG.",
    ],
    areas: ["site", "painel"],
  },
  {
    data: "2026-11-13",
    id: "previsao-hoje-e-proximos-dias",
    titulo: "Previsão “Hoje e próximos dias” em linguagem simples",
    resumo:
      "A previsão do tempo nas páginas públicas do município e do setor passa a mostrar um cartão por dia, com temperatura, chuva em palavras simples e um aviso quando a chuva prevista passa do que costuma causar alagamento ou deslizamento.",
    itens: [
      "Cada dia mostra o ícone do tempo, a máxima e a mínima e frases como “Chuva forte, cerca de 45 mm”.",
      "O aviso aparece quando a chuva prevista para o dia passa de 40 mm ou a dos próximos 3 dias passa de 80 mm, as referências do nível de atenção.",
      "Previsão do INMET e milímetros do modelo do ECMWF (ECMWF Open Data, CC BY 4.0), nos municípios acompanhados por algum cliente. A previsão por período continua na sala de situação do painel.",
    ],
    areas: ["site"],
  },
  {
    data: "2026-11-03",
    id: "resumo-da-situacao-ia",
    titulo: "Resumo da situação escrito por IA",
    resumo:
      "Quando uma ocorrência abre ou chega a um nível novo, o painel mostra um resumo curto do que está acontecendo e os próximos passos sugeridos, escritos por inteligência artificial a partir dos dados da própria ocorrência.",
    itens: [
      "O resumo diz onde está chovendo, em que nível e quantas pessoas vivem nos setores de risco afetados, com a chuva medida e o aviso do INMET quando houver.",
      "Os próximos passos vêm dos itens ainda pendentes do plano de contingência e podem citar pelo nome escolas, unidades de saúde e abrigos em risco.",
      "Aparece no alto da página da ocorrência, na linha do tempo e no relatório em PDF, com a data e o nível em que foi escrito. Fica de fora a ocorrência que voltou ao normal.",
      "O botão “Gerar resumo agora” escreve um resumo novo na hora, até uma vez a cada 10 minutos por ocorrência e 20 vezes por dia por cliente.",
      "Usa o modelo aberto Llama 3.3, da Meta, no plano gratuito da Cloudflare (Workers AI); os dados enviados ao modelo ficam guardados junto do resumo para conferência. O texto vem sempre identificado como criado por IA.",
    ],
    areas: ["painel"],
  },
  {
    data: "2026-10-29",
    id: "pagina-de-contato",
    titulo: "Formulário de contato no site",
    resumo:
      "Prefeituras, Defesas Civis e empresas podem pedir o painel completo por um formulário no site, que chega direto à caixa de e-mail do Saracura.",
    itens: [
      "Fica em /contato e abre pelos botões da página inicial e das páginas Para prefeituras e Para empresas; nestas duas, o assunto já vem escolhido.",
      "Pede nome, e-mail, a prefeitura ou a empresa e a mensagem; telefone e município são opcionais.",
      "A resposta da equipe vai para o e-mail que a pessoa informou no formulário.",
      "Quem preferir pode escrever para contato@saracura.app.br, que aparece na página e no fim das páginas de venda.",
    ],
    areas: ["site"],
  },
  {
    data: "2026-10-29",
    id: "relevo-3d",
    titulo: "Relevo em 3D no mapa dos setores",
    resumo:
      "O mapa dos setores de risco ganhou um botão 3D, que inclina a vista e mostra o relevo do terreno sob os setores.",
    itens: [
      "Aparece no mapa da página de cada município, na página do setor e na sala de situação do painel.",
      "Mostra as encostas sombreadas e o terreno em elevação, com os setores coloridos pelo nível de risco por cima.",
      "Onde o OpenStreetMap tem prédios mapeados, eles aparecem em volume a partir do zoom de bairro.",
      "Elevação do modelo aberto Terrain Tiles (Mapzen, no AWS Open Data), sem custo de uso.",
      "Um novo toque no botão volta o mapa para a vista plana, de cima.",
    ],
    areas: ["site", "painel"],
  },
  {
    data: "2026-10-29",
    id: "relatorio-ocorrencia",
    titulo: "Relatório da ocorrência para imprimir ou salvar em PDF",
    resumo:
      "Cada ocorrência gera um relatório com tudo o que foi registrado, pronto para imprimir ou salvar em PDF pelo navegador.",
    itens: [
      "Traz município, nível, período e duração, setores de risco e pessoas envolvidas, e o resumo do encerramento.",
      "Mostra a chuva da estação mais chuvosa do município, de 24 horas antes da abertura até o encerramento.",
      "Lista as ações do plano de contingência com quem fez e quando, a linha do tempo completa e as fotos.",
      "Abre pelo botão “Relatório em PDF” na página da ocorrência, no painel.",
    ],
    areas: ["painel"],
  },
  {
    data: "2026-10-29",
    id: "status-da-coleta",
    titulo: "Status da coleta",
    resumo: "Uma página pública diz se o Saracura está coletando os dados agora e quando foi a última coleta com sucesso.",
    itens: [
      "Passa para “coleta atrasada” quando nenhuma fonte de tempo real é coletada com sucesso em 30 minutos.",
      "Passa para “coleta parada” quando o processo de coleta não dá sinal há mais de 10 minutos.",
      "Mostra quantas fontes estão em dia e quais estão atrasadas.",
      "Tem um endereço próprio para serviços de monitoramento externos, que avisam a equipe do Saracura quando a coleta para.",
    ],
    areas: ["site", "dados"],
  },
  {
    data: "2026-10-28",
    id: "para-empresas",
    titulo: "Página para empresas",
    resumo: "Uma página pública explica o que o painel faz para empresas que têm ativos expostos à chuva.",
    itens: [
      "Mostra a regra dos 500 m: um ativo conta para um setor de risco quando está dentro dele ou perto da borda.",
      "Fica no menu do site, ao lado da página para prefeituras.",
    ],
    areas: ["site"],
  },
  {
    data: "2026-10-28",
    id: "valores-nos-graficos",
    titulo: "Valores ao passar o mouse nos gráficos",
    resumo: "Todos os gráficos mostram o valor exato de cada ponto ao passar o mouse sobre ele.",
    itens: [
      "Vale para chuva por hora e por dia, nível dos rios, tipos de risco, histórico de desastres e barrinhas de 24 h.",
      "Os gráficos de chuva e de rio continuam com a tabela “Ver os números”, com todos os valores.",
    ],
    areas: ["site", "painel"],
  },
  {
    data: "2026-10-28",
    id: "chuva-prevista-mm",
    titulo: "Chuva prevista em milímetros",
    resumo:
      "A previsão do tempo passa a informar quantos milímetros de chuva são esperados em cada período e nas próximas 24 e 72 horas.",
    itens: [
      "Quantidade calculada com o modelo IFS do ECMWF (dados abertos, CC BY 4.0), que publica 4 rodadas por dia.",
      "Valor médio para o município, em grade de cerca de 28 km.",
      "Aparece na previsão da página do município e da sala de situação, e no resumo do início do painel, nos municípios acompanhados por clientes.",
    ],
    areas: ["site", "painel", "dados"],
  },
  {
    data: "2026-10-28",
    id: "rios-por-email",
    titulo: "Aviso por e-mail quando o rio passa de uma cota",
    resumo:
      "Quando o nível de um rio cruza a cota de atenção, alerta ou alerta máximo definida pela equipe, o painel registra o evento e os contatos recebem e-mail.",
    itens: [
      "Usa o nível medido pelas estações da ANA, com leitura de até 3 horas.",
      "Na volta ao normal, avisa quem estava recebendo alerta ou acima.",
      "A mesma estação não repete o aviso do mesmo nível em 30 minutos; alerta máximo sempre é enviado.",
    ],
    areas: ["painel"],
  },
  {
    data: "2026-10-28",
    id: "historico-desastres",
    titulo: "Histórico de desastres por município",
    resumo:
      "Cada município mostra os desastres registrados desde 1991, com danos humanos, moradias atingidas e prejuízos declarados.",
    itens: [
      "Fonte: Atlas Digital de Desastres no Brasil (MIDR), com os registros do S2iD.",
      "Mostra os tipos mais frequentes, os meses de mais risco de chuva forte e a lista de registros com filtros.",
      "Indica quais eventos tiveram situação de emergência ou calamidade reconhecida pelo governo federal.",
    ],
    areas: ["site", "dados"],
  },
  {
    data: "2026-10-28",
    id: "empresas",
    titulo: "Monitoramento de ativos para empresas",
    resumo:
      "Empresas cadastram seus ativos (lojas, centros de distribuição, obras) e veem quais estão perto de setores de risco e com chuva forte.",
    itens: [
      "Um ativo conta para um setor de risco quando está dentro dele ou a até 500 m; quando o setor sobe de nível, o ativo aparece na sala de situação e no e-mail de aviso.",
      "Cadastro um a um ou por planilha CSV (nome, latitude e longitude), com prévia antes de importar.",
      "Ao cadastrar um ativo em qualquer município do país, a empresa passa a acompanhar esse município.",
    ],
    areas: ["painel"],
  },
  {
    data: "2026-10-28",
    id: "locais-monitorados",
    titulo: "Escolas, unidades de saúde e abrigos nos setores",
    resumo:
      "O painel mostra quais escolas, unidades de saúde e abrigos estão dentro ou perto de cada setor de risco, e inclui esses locais nos e-mails de alerta.",
    itens: [
      "Escolas do IBGE (CNEFE, Censo 2022) e unidades de saúde do CNES carregadas automaticamente nos municípios dos clientes.",
      "A equipe cadastra abrigos, pontes e outros locais, com ou sem coordenada.",
      "Os locais aparecem no mapa do setor e na sala de situação. Locais da equipe também podem ser importados por planilha CSV.",
    ],
    areas: ["painel", "dados"],
  },
  {
    data: "2026-10-28",
    id: "rios-e-previsao",
    titulo: "Nível dos rios e previsão do tempo",
    resumo:
      "Os municípios acompanhados por clientes mostram o nível das réguas da ANA nas últimas 72 horas e a previsão do INMET para os próximos dias.",
    itens: [
      "A equipe define as cotas de atenção, alerta e alerta máximo de cada estação.",
      "Previsão por manhã, tarde e noite nos dois primeiros dias e por dia nos três seguintes.",
    ],
    areas: ["site", "painel", "dados"],
  },
  {
    data: "2026-10-28",
    id: "ocorrencias-e-graficos",
    titulo: "Ocorrências com fotos e gráficos de chuva",
    resumo:
      "As ocorrências recebem fotos e mostram a chuva do dia anterior até o encerramento; o site e o painel ganham gráficos de chuva por hora e por dia.",
    itens: [
      "Gráficos com as linhas de referência de atenção, alerta e alerta máximo e, na ocorrência, os momentos da linha do tempo.",
      "Fotos anexadas pela equipe, com legenda.",
    ],
    areas: ["site", "painel"],
  },
  {
    data: "2026-10-27",
    id: "painel",
    titulo: "Painel da defesa civil",
    resumo:
      "Área logada para a equipe: sala de situação, regras de alerta, contatos que recebem os avisos, ocorrências, plano de contingência e equipe.",
    itens: [
      "Cada setor tem nível calculado pela chuva e pelos avisos oficiais.",
      "E-mail automático para os contatos que escolheram aquele nível, quando ele sobe.",
      "Plano de contingência em lista de ações por nível, que vira checklist na ocorrência.",
    ],
    areas: ["painel"],
  },
  {
    data: "2026-10-27",
    id: "site-publico",
    titulo: "Site público com o risco de cada município",
    resumo:
      "Qualquer pessoa vê o Brasil agora, cada estado, cada município e cada setor de risco, com a chuva medida e os avisos em vigor.",
    itens: [
      "Setores de risco do Serviço Geológico do Brasil, chuva do CEMADEN e da ANA, avisos do INMET.",
      "“Acontecendo agora” com os eventos das últimas horas.",
      "Páginas que explicam as fontes e como cada número é calculado.",
    ],
    areas: ["site", "dados"],
  },
];
