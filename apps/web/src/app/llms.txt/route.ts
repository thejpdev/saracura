import { LEVEL_HINT, RAIN_THRESHOLDS } from "@saracura/core";
import { NOVIDADES } from "@/content/novidades";
import { SITE_DESCRIPTION, absUrl } from "@/lib/site";
import { UF_NOME } from "@/lib/uf";

/**
 * /llms.txt: resumo do Saracura em Markdown para assistentes de IA (ChatGPT, Claude, Perplexity, Google).
 * Só repete o que as páginas públicas já dizem; as funcionalidades vêm da lista de novidades, para não
 * desatualizar. O painel logado não aparece aqui.
 */
export function GET() {
  const nivel = (l: keyof typeof RAIN_THRESHOLDS) =>
    `${RAIN_THRESHOLDS[l].h1} mm em 1 h, ${RAIN_THRESHOLDS[l].h24} mm em 24 h ou ${RAIN_THRESHOLDS[l].h72} mm em 72 h`;

  const texto = `# Saracura

> ${SITE_DESCRIPTION} O Saracura cruza a chuva medida (CEMADEN e ANA), os avisos meteorológicos do INMET e os setores de risco geológico do Serviço Geológico do Brasil (SGB) em cada município brasileiro, e mostra onde há gente em área de risco e quanta chuva caiu ali.

O site público é gratuito e mostra a situação de cada município. O painel pago, para Defesa Civil, prefeituras e empresas, usa os mesmos dados para avisar a equipe, abrir a ocorrência com o plano de contingência e registrar cada passo.

## Como citar

- Cite a página do município (ex.: ${absUrl("/petropolis-rj")}) e a hora de atualização que aparece nela: os números mudam a cada coleta.
- O Saracura não é alerta oficial. Alertas à população são da Defesa Civil (telefone 199) e chegam pelo Defesa Civil Alerta.
- O Saracura não prevê deslizamento e não cobre cidades sem setorização do SGB.

## Páginas principais

- [Brasil agora](${absUrl("/")}): situação do país, estados e municípios em atenção ou acima.
- [Acontecendo agora](${absUrl("/agora")}): municípios que subiram de nível, avisos de perigo do INMET e chuva forte nas últimas 48 horas.
- [Como calculamos](${absUrl("/metodologia")}): fontes, regra da chuva sobre cada setor e tabela de níveis.
- [Saúde das fontes](${absUrl("/fontes")}): quando cada fonte pública foi coletada e quão novo é o dado.
- [Status da coleta](${absUrl("/status")}): se a coleta está funcionando agora.
- [Para prefeituras](${absUrl("/para-prefeituras")}): o painel da Defesa Civil.
- [Para empresas](${absUrl("/para-empresas")}): monitoramento de ativos da empresa perto de áreas de risco.
- [Fale com a gente](${absUrl("/contato")}): formulário para contratar o painel (prefeituras e empresas).
- [Novidades](${absUrl("/novidades")}): cada funcionalidade nova e quando chegou.

## Fontes de dados

- Setores de risco: setorização de risco geológico do Serviço Geológico do Brasil (SGB), só setores de grau alto e muito alto, com tipo de processo, pessoas e domicílios estimados na data do mapeamento.
- Chuva medida: pluviômetros do CEMADEN (acumulados de 1 h a 96 h) e estações telemétricas da ANA.
- Avisos: avisos meteorológicos do INMET, com o polígono e a lista de municípios atingidos.
- Municípios: códigos, limites e população do IBGE (Censo 2022).
- Chuva prevista em milímetros: modelo IFS do ECMWF (ECMWF Open Data, CC BY 4.0).

## Como o nível é calculado

- A chuva de um setor é a média das estações num raio de 10 km, com mais peso para a mais perto, usando só leituras de até 3 horas. Setor sem estação no raio aparece como "sem estação", nunca como zero.
- Estação com valor muito acima das vizinhas fica "em verificação" e sai do cálculo.
- O nível do setor é o maior entre o aviso oficial que cobre o setor e o nível pela chuva medida. Basta um acumulado passar do valor:
  - Atenção: ${nivel("atencao")}. ${LEVEL_HINT.atencao}
  - Alerta: ${nivel("alerta")}. ${LEVEL_HINT.alerta}
  - Alerta máximo: ${nivel("alerta_maximo")}. ${LEVEL_HINT.alerta_maximo}

## Funcionalidades

${NOVIDADES.map((n) => `- ${n.titulo} (${n.data}): ${n.resumo}`).join("\n")}

## Estados

${Object.entries(UF_NOME)
  .map(([uf, nome]) => `- [${nome}](${absUrl(`/estado/${uf.toLowerCase()}`)})`)
  .join("\n")}
`;
  return new Response(texto, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
