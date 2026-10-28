import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { MunicipalitySearch } from "@/components/municipality-search";
import { CountUp, LevelSimulator, Reveal } from "@/components/pitch";
import { getNationalOverview, isConfigured } from "@/lib/data";

export const metadata: Metadata = {
  title: "Para prefeituras",
  description:
    "O painel da Defesa Civil no Saracura: limiares próprios, aviso por e-mail, ocorrência com o plano de contingência e registro de cada passo.",
};

/** E-mail ou telefone comercial, definido no .env (SARACURA_CONTATO). */
const CONTATO = process.env.SARACURA_CONTATO?.trim();

/* Cada frase descreve o que já funciona no painel; confira no código antes de mudar (ver AGENTS.md). */
const RECURSOS: { titulo: string; texto: string; icone: ReactNode; destaque?: boolean }[] = [
  {
    titulo: "Sala de situação",
    texto:
      "O mapa dos setores de risco de cada município com o nível de agora, a chuva medida perto deles, o nível dos rios, a previsão e os avisos oficiais das últimas 48 horas, numa só tela.",
    icone: <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" />,
    destaque: true,
  },
  {
    titulo: "Limiares da sua Defesa Civil",
    texto:
      "Chuva em 1, 24 e 72 horas para cada nível, com valores separados para os setores de risco muito alto. Começa pela referência nacional e recalcula os setores na hora em que você salva.",
    icone: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  },
  {
    titulo: "Aviso por e-mail",
    texto:
      "Cada pessoa escolhe os níveis que quer receber. O e-mail diz quantas pessoas estão nos setores afetados e leva direto à ocorrência.",
    icone: <path d="M3 6h18v12H3zM3 7l9 6 9-6" />,
  },
  {
    titulo: "Ocorrência com linha do tempo",
    texto:
      "Abre sozinha no nível que a equipe escolher, ou à mão para um deslizamento ou chamado. Junta o checklist, as anotações, as fotos de campo tiradas pelo celular e a chuva durante o evento.",
    icone: <path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />,
    destaque: true,
  },
  {
    titulo: "Plano de contingência",
    texto:
      "As ações de cada nível viram o checklist da ocorrência. Dá para começar por uma sugestão com 14 ações e ajustar ao plano do município.",
    icone: <path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />,
  },
  {
    titulo: "Cotas dos rios",
    texto:
      "Para cada régua da ANA no município, a equipe define as cotas de atenção, alerta e alerta máximo e recebe e-mail quando o rio passa delas.",
    icone: <path d="M2 8c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 14c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 20c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2" />,
  },
  {
    titulo: "Escolas, saúde e abrigos",
    texto:
      "Escolas e unidades de saúde entram sozinhas, das bases do IBGE e do Ministério da Saúde. A equipe cadastra abrigos e outros locais, um a um ou por planilha.",
    icone: <path d="M3 21h18M5 21V10l7-5 7 5v11M10 21v-5h4v5" />,
  },
  {
    titulo: "Previsão em milímetros",
    texto:
      "A previsão do INMET por período, com a chuva esperada em milímetros calculada pelo modelo do ECMWF e os totais das próximas 24 e 72 horas.",
    icone: <path d="M7 18a4 4 0 0 1-.6-8 6 6 0 0 1 11.5 1.5A3.5 3.5 0 0 1 17.5 18zM9 21l1-2M13 21l1-2" />,
  },
  {
    titulo: "Equipe e permissões",
    texto:
      "Convite por e-mail e quatro papéis, de administrador a somente leitura. Toda mudança no painel fica registrada.",
    icone: <path d="M16 20v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 20v-1a3 3 0 0 0-2-2.8M17 5.2a3 3 0 0 1 0 5.6" />,
    destaque: true,
  },
];

const FONTES = [
  ["Serviço Geológico do Brasil", "setores de risco"],
  ["CEMADEN", "chuva medida"],
  ["ANA", "chuva e nível dos rios"],
  ["INMET", "avisos e previsão"],
  ["ECMWF", "chuva prevista, CC BY 4.0"],
  ["IBGE", "escolas, Censo 2022"],
  ["CNES", "unidades de saúde"],
  ["Atlas Digital de Desastres", "histórico desde 1991"],
] as const;

const PASSOS = [
  ["Você diz quais municípios acompanhar", "Um município, vários, ou os de um consórcio."],
  [
    "O painel abre com os dados no lugar",
    "Setores de risco, chuva, rios, previsão, escolas e unidades de saúde entram sozinhos, sem implantação.",
  ],
  ["A equipe entra", "Você convida as pessoas por e-mail e escolhe o papel de cada uma."],
  [
    "Cada Defesa Civil ajusta o seu",
    "Limiares, plano de contingência e quem recebe os avisos. Até lá, valem os limiares de referência nacional.",
  ],
] as const;

export default function ParaPrefeiturasPage() {
  return (
    <main className="sr-page sr-pitch">
      <header className="sr-pitch-hero">
        <div className="sr-pitch-hero-text">
          <p className="sr-eyebrow">Para Defesa Civil e prefeituras</p>
          <h1>Do alerta de chuva à ação da equipe, num só painel.</h1>
          <p className="sr-lead">
            O Saracura acompanha a chuva, os rios e os avisos oficiais em cada setor de risco do município. Quando o
            nível sobe, avisa quem precisa saber, abre a ocorrência com o plano de contingência e registra cada passo da
            equipe.
          </p>
          <div className="sr-cta-actions">
            <a href="#contato" className="sr-button">
              Quero o painel no meu município
            </a>
            <a href="#seu-municipio" className="sr-button sr-button-ghost">
              Ver meu município agora
            </a>
          </div>
        </div>
        <section className="sr-pitch-sim" aria-labelledby="sim-titulo">
          <h2 id="sim-titulo" className="sr-pitch-sim-title">
            Escolha um nível e veja o que acontece
          </h2>
          <LevelSimulator />
        </section>
      </header>

      <Suspense fallback={null}>
        <Numeros />
      </Suspense>

      <section className="sr-pitch-section" aria-labelledby="recursos">
        <div className="sr-pitch-head">
          <p className="sr-eyebrow">O que o painel entrega</p>
          <h2 id="recursos">Tudo o que a Defesa Civil acompanha, ligado entre si</h2>
        </div>
        <div className="sr-pitch-bento">
          {RECURSOS.map((r, i) => (
            <Reveal key={r.titulo} i={i} className={`sr-pitch-feature${r.destaque ? " is-wide" : ""}`}>
              <span className="sr-pitch-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">{r.icone}</svg>
              </span>
              <h3>{r.titulo}</h3>
              <p>{r.texto}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="sr-pitch-section sr-pitch-sources" aria-labelledby="fontes">
        <div className="sr-pitch-head">
          <p className="sr-eyebrow">Dados públicos, com origem</p>
          <h2 id="fontes">Bases oficiais, com a fonte de cada dado</h2>
          <p className="sr-muted">
            O Saracura junta as bases públicas que a Defesa Civil já conhece e mostra a origem de cada número.{" "}
            <Link href="/metodologia">Veja como cada nível é calculado</Link>.
          </p>
        </div>
        <ul className="sr-pitch-chips">
          {FONTES.map(([nome, uso], i) => (
            <li key={nome}>
              <Reveal i={i}>
                <strong>{nome}</strong> <span>{uso}</span>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section className="sr-pitch-section" aria-labelledby="comecar">
        <div className="sr-pitch-head">
          <p className="sr-eyebrow">Como começar</p>
          <h2 id="comecar">Do primeiro contato ao painel em uso</h2>
        </div>
        <ol className="sr-pitch-steps">
          {PASSOS.map(([t, d], i) => (
            <li key={t}>
              <Reveal i={i}>
                <span className="sr-pitch-step-n" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{t}</h3>
                <p>{d}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>

      <section id="seu-municipio" className="sr-pitch-try" aria-labelledby="try">
        <div>
          <h2 id="try">Veja o seu município agora</h2>
          <p className="sr-muted">
            A página pública já mostra os setores de risco, a chuva e os avisos de cada município, sem cadastro.
          </p>
        </div>
        <MunicipalitySearch placeholder="Digite o município, ex.: Petrópolis" />
      </section>

      <section className="sr-pitch-biz" aria-labelledby="empresas">
        <h2 id="empresas">Também para empresas</h2>
        <p className="sr-muted">
          Lojas, centros de distribuição e obras cadastrados no mapa, um a um ou por planilha. Um ativo conta para um
          setor de risco quando está dentro dele ou a até 500 m; quando o setor sobe de nível, o ativo aparece na sala de
          situação e no e-mail de aviso.
        </p>
      </section>

      <section id="contato" className="sr-cta sr-pitch-cta" aria-labelledby="contato-titulo">
        <div>
          <h2 id="contato-titulo">Fale com a gente</h2>
          <p className="sr-muted">
            Escreva com o nome do município e um contato da Defesa Civil. Mostramos o painel com os dados do seu
            município.
          </p>
        </div>
        <p className="sr-contact">
          {CONTATO ? <strong>{CONTATO}</strong> : <span className="sr-muted">Canal de contato em definição.</span>}
        </p>
      </section>
    </main>
  );
}

/** Números do país, ao vivo: mostram que os dados já estão carregados antes de qualquer contrato. */
async function Numeros() {
  if (!isConfigured()) return null;
  const o = await getNationalOverview().catch(() => null);
  if (!o) return null;
  const t = o.totais;
  const itens = [
    [t.municipios_com_setor, "municípios com setores de risco mapeados"],
    [t.setores, "setores de risco alto e muito alto"],
    [t.pessoas_em_setores, "pessoas vivendo nesses setores, pela estimativa do SGB"],
    [t.estacoes_com_dado, "estações de chuva com leitura nas últimas 3 horas"],
  ] as const;
  return (
    <section className="sr-pitch-nums" aria-label="O Saracura hoje">
      {itens.map(([v, rotulo]) => (
        <div key={rotulo} className="sr-pitch-num">
          <CountUp value={v} />
          <span className="sr-pitch-num-label">{rotulo}</span>
        </div>
      ))}
    </section>
  );
}
