/**
 * Novidades do Saracura (página pública /novidades). A mais nova fica no topo.
 *
 * Como escrever (vale para pessoas e para IA; ver AGENTS.md na raiz):
 * - Uma entrada por funcionalidade importante, no mesmo PR que a entrega.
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
    data: "2026-10-28",
    id: "valores-nos-graficos",
    titulo: "Valores ao passar o mouse nos gráficos",
    resumo: "Todos os gráficos mostram o valor exato do ponto ao passar o mouse ou tocar nele.",
    itens: [
      "Vale para chuva por hora e por dia, nível dos rios, tipos de risco, histórico de desastres e barrinhas de 24 h.",
      "Cada gráfico mantém a tabela “Ver os números” com todos os valores.",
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
      "Quantidade calculada com o modelo IFS do ECMWF (dados abertos, CC BY 4.0), atualizado 4 vezes por dia.",
      "Valor médio para o município, em grade de cerca de 28 km.",
      "Aparece na página do município, na sala de situação e no início do painel, ao lado da previsão do INMET.",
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
      "Sem repetição da mesma estação no mesmo nível em 30 minutos.",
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
      "Ativo a até 500 m de um setor de risco entra nos alertas da empresa.",
      "Importação de planilha CSV com nome e coordenadas, com prévia antes de salvar.",
      "Empresas podem acompanhar qualquer município do país.",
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
      "Escolas do IBGE (CNEFE, Censo 2022) e unidades de saúde do CNES carregadas automaticamente.",
      "A equipe cadastra abrigos, pontes e outros locais, com ou sem coordenada.",
      "Os locais aparecem no mapa do setor e na sala de situação.",
    ],
    areas: ["painel", "dados"],
  },
  {
    data: "2026-10-28",
    id: "rios-e-previsao",
    titulo: "Nível dos rios e previsão do tempo",
    resumo:
      "Os municípios acompanhados mostram o nível das réguas da ANA nas últimas 72 horas e a previsão do INMET para os próximos dias.",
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
      "As ocorrências recebem fotos e mostram a chuva antes e durante o evento; o site e o painel ganham gráficos de chuva por hora e por dia.",
    itens: [
      "Gráficos com as linhas de referência de atenção, alerta e alerta máximo.",
      "Fotos anexadas pela equipe, com data e autor.",
    ],
    areas: ["site", "painel"],
  },
  {
    data: "2026-10-27",
    id: "painel",
    titulo: "Painel da defesa civil",
    resumo:
      "Área logada para a equipe: sala de situação, alertas por setor, contatos que recebem os avisos, ocorrências e plano de contingência.",
    itens: [
      "Cada setor tem nível calculado pela chuva e pelos avisos oficiais.",
      "E-mail automático para os contatos quando o nível sobe.",
      "Plano de contingência em lista de ações por nível.",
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
