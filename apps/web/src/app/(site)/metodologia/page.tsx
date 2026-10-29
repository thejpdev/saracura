import { LEVEL_HINT, RAIN_THRESHOLDS } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { LevelBadge } from "@/components/level-badge";
import { JsonLd } from "@/components/json-ld";
import { pageMeta } from "@/lib/site";

const mmNivel = (l: keyof typeof RAIN_THRESHOLDS) =>
  `${RAIN_THRESHOLDS[l].h1} mm em 1 h, ${RAIN_THRESHOLDS[l].h24} mm em 24 h ou ${RAIN_THRESHOLDS[l].h72} mm em 72 h`;

/** As mesmas regras da página em perguntas e respostas, o formato que buscadores e assistentes de IA citam. */
const FAQ: [string, string][] = [
  [
    "De onde vêm os dados do Saracura?",
    "De quatro fontes públicas, coletadas automaticamente: setores de risco geológico de grau alto e muito alto do Serviço Geológico do Brasil (SGB), pluviômetros do CEMADEN e estações telemétricas da ANA, avisos meteorológicos do INMET e códigos, limites e população do IBGE (Censo 2022).",
  ],
  [
    "Como o Saracura calcula a chuva sobre um setor de risco?",
    "É a média das estações num raio de 10 km do setor, com mais peso para a mais perto, usando só leituras de até 3 horas. Setor sem estação no raio aparece como “sem estação”, nunca como zero.",
  ],
  [
    "Como o Saracura define o nível de risco de um setor?",
    `O nível é o maior entre o aviso oficial que cobre o setor e o nível pela chuva medida. Pela chuva: atenção com ${mmNivel("atencao")}; alerta com ${mmNivel("alerta")}; alerta máximo com ${mmNivel("alerta_maximo")}. Basta um dos três acumulados passar do valor.`,
  ],
  [
    "O Saracura é um alerta oficial?",
    "Não. Os alertas à população são da Defesa Civil (199) e chegam pelo Defesa Civil Alerta. O Saracura não prevê deslizamento: mostra onde há gente em área de risco e quanta chuva caiu ali, e não cobre cidades sem setorização do SGB.",
  ],
];

const FAQ_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
};

export const metadata: Metadata = pageMeta({
  title: "Como calculamos",
  description: "De onde vêm os dados, como o nível de cada setor é calculado e o que o Saracura não é.",
  path: "/metodologia",
});

const SECOES = [
  ["dados", "De onde vêm os dados"],
  ["chuva", "Chuva sobre cada setor"],
  ["nivel", "Nível de cada setor"],
  ["agora", "O que entra em “Acontecendo agora”"],
  ["limites", "O que o Saracura não é"],
] as const;

export default function MetodologiaPage() {
  return (
    <main className="sr-page sr-doc">
      <JsonLd data={FAQ_LD} />
      <header className="sr-doc-head">
        <p className="sr-eyebrow">Metodologia</p>
        <h1>Como calculamos</h1>
        <p className="sr-lead">Regras simples e públicas, para que qualquer técnico possa conferir cada número.</p>
      </header>

      <nav className="sr-toc" aria-label="Nesta página">
        <p className="sr-toc-title">Nesta página</p>
        <ol>
          {SECOES.map(([id, titulo]) => (
            <li key={id}>
              <a href={`#${id}`}>{titulo}</a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="sr-doc-body sr-prose">
        <section id="dados" className="sr-doc-section">
          <h2>1. De onde vêm os dados</h2>
          <p className="sr-doc-summary">Quatro fontes públicas, coletadas automaticamente. Nada é digitado à mão.</p>
          <ul>
            <li>
              <strong>Setores de risco:</strong> setorização de risco geológico do Serviço Geológico do Brasil (SGB).
              Traz só setores de grau alto e muito alto, com tipo de processo, pessoas e domicílios estimados na data do
              mapeamento.
            </li>
            <li>
              <strong>Chuva:</strong> pluviômetros do CEMADEN (acumulados de 1 h a 96 h) e estações telemétricas da ANA.
            </li>
            <li>
              <strong>Avisos:</strong> avisos meteorológicos do INMET, com o polígono e a lista de municípios atingidos.
            </li>
            <li>
              <strong>Municípios:</strong> códigos, limites e população do IBGE (Censo 2022).
            </li>
          </ul>
          <p>
            A <Link href="/fontes">página de saúde das fontes</Link> mostra quando cada uma foi coletada pela última
            vez.
          </p>
        </section>

        <section id="chuva" className="sr-doc-section">
          <h2>2. Chuva sobre cada setor</h2>
          <p className="sr-doc-summary">
            A chuva de um setor é a média das estações próximas, com mais peso para a mais perto.
          </p>
          <ul className="sr-rule-cards">
            <li>
              <strong>10 km</strong>
              <span>raio em volta do setor onde buscamos estações</span>
            </li>
            <li>
              <strong>3 h</strong>
              <span>idade máxima da leitura para a estação entrar na conta</span>
            </li>
            <li>
              <strong>Mais perto pesa mais</strong>
              <span>média ponderada pela distância de cada estação</span>
            </li>
          </ul>
          <p>Setor sem estação no raio aparece como “sem estação”, nunca como zero.</p>
          <p>
            Uma estação com valor muito acima das vizinhas (por exemplo, 300 mm em 24 h com as estações a 20 km quase
            secas) fica <strong>em verificação</strong> e sai do cálculo até voltar ao normal.
          </p>
        </section>

        <section id="nivel" className="sr-doc-section">
          <h2>3. Nível de cada setor</h2>
          <p className="sr-doc-summary">
            O nível é o maior entre o aviso oficial que cobre o setor e o nível pela chuva medida.
          </p>
          <p>O nível pela chuva segue esta tabela:</p>
          <div className="sr-table-wrap">
            <table className="sr-table">
              <thead>
                <tr>
                  <th scope="col">Nível pela chuva</th>
                  <th scope="col" className="sr-num">
                    1 h
                  </th>
                  <th scope="col" className="sr-num">
                    24 h
                  </th>
                  <th scope="col" className="sr-num">
                    72 h
                  </th>
                </tr>
              </thead>
              <tbody>
                {(["atencao", "alerta", "alerta_maximo"] as const).map((l) => (
                  <tr key={l}>
                    <td>
                      <LevelBadge level={l} />
                    </td>
                    <td className="sr-num">{RAIN_THRESHOLDS[l].h1} mm</td>
                    <td className="sr-num">{RAIN_THRESHOLDS[l].h24} mm</td>
                    <td className="sr-num">{RAIN_THRESHOLDS[l].h72} mm</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sr-small sr-muted">Basta um dos três acumulados passar do valor para o setor subir de nível.</p>
          <dl className="sr-legend-dl">
            {(["normal", "atencao", "alerta", "alerta_maximo"] as const).map((l) => (
              <div key={l}>
                <dt>
                  <LevelBadge level={l} />
                </dt>
                <dd>{LEVEL_HINT[l]}</dd>
              </div>
            ))}
          </dl>
          <p>
            Esses limiares são uma referência nacional. Cada encosta reage diferente: no painel da Defesa Civil, cada
            município ajusta os limiares dos próprios setores.
          </p>
        </section>

        <section id="agora" className="sr-doc-section">
          <h2>4. O que entra em &ldquo;Acontecendo agora&rdquo;</h2>
          <p className="sr-doc-summary">Só mudanças que importam, sem repetir o mesmo município a toda hora.</p>
          <p>A cada coleta, comparamos a situação nova com a anterior e registramos:</p>
          <ul>
            <li>
              Município que sobe para <strong>alerta</strong> ou <strong>alerta máximo</strong>, ou para atenção com
              1.000 pessoas ou mais nos setores de risco.
            </li>
            <li>Aviso novo do INMET de perigo ou grande perigo.</li>
            <li>Chuva forte numa estação confiável: 40 mm em 1 h ou 80 mm em 24 h.</li>
            <li>Município que estava em alerta e voltou ao normal.</li>
          </ul>
          <p>
            Cada município aparece no máximo uma vez por nível a cada 6 h (chuva forte, uma vez a cada 12 h). Quando
            mais de três municípios do mesmo estado sobem juntos para o mesmo nível, viram um item só. O feed guarda 7
            dias.
          </p>
        </section>

        <section id="limites" className="sr-doc-section sr-callout" role="note">
          <h2>5. O que o Saracura não é</h2>
          <ul>
            <li>
              Não é alerta oficial. Os alertas à população são da Defesa Civil (199) e chegam pelo Defesa Civil Alerta.
            </li>
            <li>Não prevê deslizamento. Mostra onde há gente em área de risco e quanta chuva caiu ali.</li>
            <li>
              Não cobre cidades sem setorização do SGB. Muitas capitais fazem o próprio mapeamento, que ainda não está
              aqui.
            </li>
          </ul>
        </section>
      </div>
    </main>
  );
}
