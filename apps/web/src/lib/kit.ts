import type { DisasterHistory, Snapshot } from "./types";

/*
 * Kit de emergência para 72 horas: a lista base (orientação da Defesa Civil nacional e da Cruz Vermelha) e os itens
 * de cada risco do município. Conteúdo fixo, sem consulta ao banco: os riscos vêm da página do município, que já
 * está em cache.
 */

export type Risco = "inundacao" | "deslizamento" | "seca";
export type KitItem = { id: string; texto: string; nota?: string };
export type KitGrupo = { id: string; titulo: string; itens: KitItem[] };

export const KIT_BASE: KitGrupo[] = [
  {
    id: "agua",
    titulo: "Água e comida",
    itens: [
      { id: "agua", texto: "Água potável: 4 litros por pessoa por dia, para 3 dias", nota: "uma família de 4 precisa de 48 litros" },
      { id: "comida", texto: "Comida que não estraga e não precisa de cozinhar: enlatados, biscoito, castanhas, barras" },
      { id: "abridor", texto: "Abridor de latas, copos e talheres descartáveis" },
    ],
  },
  {
    id: "saude",
    titulo: "Saúde e higiene",
    itens: [
      { id: "remedios", texto: "Remédios de uso contínuo para 7 dias e cópia das receitas" },
      { id: "socorros", texto: "Kit de primeiros socorros: curativos, gaze, antisséptico, analgésico" },
      { id: "higiene", texto: "Sabonete, escova e pasta de dente, papel higiênico, absorventes, álcool em gel" },
      { id: "mascara", texto: "Máscaras e luvas descartáveis" },
    ],
  },
  {
    id: "luz",
    titulo: "Luz e comunicação",
    itens: [
      { id: "lanterna", texto: "Lanterna com pilhas ou baterias extras" },
      { id: "radio", texto: "Rádio a pilha, para ouvir os avisos se faltar luz e internet" },
      { id: "carregador", texto: "Carregador portátil (power bank) carregado e cabo do celular" },
      { id: "apito", texto: "Apito, para pedir socorro sem gastar a voz" },
    ],
  },
  {
    id: "documentos",
    titulo: "Documentos e dinheiro",
    itens: [
      { id: "docs", texto: "Documentos de todos (RG, CPF, certidões, cartão do SUS) em saco plástico fechado" },
      { id: "contatos", texto: "Lista de telefones da família e de emergência em papel" },
      { id: "dinheiro", texto: "Dinheiro em espécie, em notas pequenas" },
      { id: "chaves", texto: "Cópia das chaves de casa e do carro" },
    ],
  },
  {
    id: "roupa",
    titulo: "Roupa e abrigo",
    itens: [
      { id: "roupa", texto: "Uma muda de roupa e calçado fechado para cada pessoa" },
      { id: "coberta", texto: "Cobertor ou manta, capa de chuva" },
      { id: "especiais", texto: "Itens de bebês, idosos e pessoas com deficiência: fraldas, leite, óculos, aparelho auditivo" },
      { id: "pets", texto: "Ração, água, coleira e caixa de transporte para os animais" },
    ],
  },
];

export const KIT_RISCO: Record<Risco, KitGrupo & { resumo: string; sinais?: string[] }> = {
  inundacao: {
    id: "inundacao",
    titulo: "Enchente e alagamento",
    resumo: "A cidade tem áreas que alagam ou que o rio invade.",
    itens: [
      { id: "botas", texto: "Botas de borracha e luvas grossas" },
      { id: "sacos", texto: "Sacos plásticos grandes para proteger documentos, remédios e eletrônicos" },
      { id: "alto", texto: "Saber onde fica o lugar alto mais próximo e o caminho até ele" },
      { id: "energia", texto: "Saber desligar a energia e o gás da casa antes de sair" },
    ],
    sinais: [
      "Não atravesse rua ou ponte com água corrente: 15 cm derrubam um adulto e 60 cm arrastam um carro.",
      "Se a água começar a subir, desligue a energia, suba objetos e vá para o lugar alto.",
      "Depois da enchente, não beba água da torneira sem ferver e descarte comida que molhou.",
    ],
  },
  deslizamento: {
    id: "deslizamento",
    titulo: "Deslizamento de terra",
    resumo: "A cidade tem encostas onde a terra pode descer com chuva forte.",
    itens: [
      { id: "rota", texto: "Combinar com a família a rota de saída e o ponto de encontro fora da encosta" },
      { id: "mochila", texto: "Deixar o kit numa mochila perto da porta, pronto para sair à noite" },
    ],
    sinais: [
      "Rachaduras novas em paredes, pisos ou no terreno.",
      "Portas e janelas que começam a emperrar.",
      "Árvores, postes ou muros inclinando.",
      "Água barrenta minando do chão ou da encosta, ou estalos e barulho de terra.",
      "Viu algum sinal ou choveu muito? Saia de casa e ligue 199.",
    ],
  },
  seca: {
    id: "seca",
    titulo: "Estiagem e seca",
    resumo: "A cidade já teve registros de estiagem, seca ou falta de água.",
    itens: [
      { id: "reserva", texto: "Reservatório de água limpo e tampado (evita o mosquito da dengue)" },
      { id: "hidratacao", texto: "Soro de reidratação oral e garrafas para levar água" },
      { id: "protecao", texto: "Protetor solar, chapéu e umidificador ou toalha molhada no quarto" },
    ],
    sinais: [
      "Economize água: reaproveite a da máquina de lavar e feche a torneira ao escovar os dentes.",
      "Não faça queimadas nem jogue bituca de cigarro no mato.",
      "Beba água ao longo do dia, principalmente crianças e idosos.",
    ],
  },
};

const INUNDACAO = /inunda|alagam|enxurr|enchente/i;
const DESLIZAMENTO = /desliza|movimento de massa|queda|rolamento|corrida|eros/i;
const SECA = /estiagem|seca/i;

/** Riscos do município pela setorização do SGB e pelo histórico de desastres (Atlas). */
export function riscosDoMunicipio(s: Snapshot | null, h: DisasterHistory | null): Risco[] {
  const tipos = [
    ...(s?.areas.por_tipologia ?? []).map((t) => t.tipologia),
    ...(h?.por_tipo ?? []).filter((t) => t.n > 0).map((t) => t.tipo),
  ];
  const out: Risco[] = [];
  if (tipos.some((t) => INUNDACAO.test(t))) out.push("inundacao");
  if (tipos.some((t) => DESLIZAMENTO.test(t))) out.push("deslizamento");
  if (tipos.some((t) => SECA.test(t))) out.push("seca");
  return out;
}

/** Endereço público do kit de um município (o mesmo do QR code do cartaz). */
export const kitPath = (slug: string) => `/${slug}/kit`;
