import Link from "next/link";
import type { ReactNode } from "react";
import { MunicipalitySearch } from "./municipality-search";
import { CountUp, Reveal } from "./pitch";
import { type Assunto, CONTATO_EMAIL } from "@/lib/contato";
import { getNationalOverview, isConfigured } from "@/lib/data";

/* Blocos das páginas de venda (Para prefeituras, Para empresas). Cada frase descreve o que já funciona; confira no
   código antes de mudar (ver AGENTS.md). */

export type Recurso = { titulo: string; texto: string; icone: ReactNode; destaque?: boolean };

export function Recursos({ eyebrow, titulo, recursos }: { eyebrow: string; titulo: string; recursos: Recurso[] }) {
  return (
    <section className="sr-pitch-section" aria-labelledby="recursos">
      <div className="sr-pitch-head">
        <p className="sr-eyebrow">{eyebrow}</p>
        <h2 id="recursos">{titulo}</h2>
      </div>
      <div className="sr-pitch-bento">
        {recursos.map((r, i) => (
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
  );
}

const GRUPOS: { tema: string; icone: ReactNode; fontes: [string, string][] }[] = [
  {
    tema: "Áreas de risco",
    icone: <path d="M3 20h18L14 5l-3.5 6L8 8 3 20z" />,
    fontes: [
      ["Serviço Geológico do Brasil", "Setores de risco alto e muito alto, com a estimativa de moradores"],
      ["Atlas Digital de Desastres no Brasil", "Desastres registrados desde 1991, com os dados do S2iD"],
    ],
  },
  {
    tema: "Chuva",
    icone: <path d="M7 16a4 4 0 0 1-.6-8 6 6 0 0 1 11.5 1.5A3.5 3.5 0 0 1 17.5 16zM9 20l1-2M13 20l1-2" />,
    fontes: [
      ["CEMADEN", "Pluviômetros automáticos"],
      ["ANA", "Pluviômetros da rede hidrometeorológica"],
      ["ECMWF", "Chuva prevista em milímetros (CC BY 4.0)"],
    ],
  },
  {
    tema: "Rios, avisos e previsão",
    icone: <path d="M2 9c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 16c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2" />,
    fontes: [
      ["ANA", "Nível dos rios nas réguas das estações"],
      ["INMET", "Avisos meteorológicos e previsão do tempo"],
    ],
  },
  {
    tema: "Locais",
    icone: <path d="M3 21h18M5 21V10l7-5 7 5v11M10 21v-5h4v5" />,
    fontes: [
      ["IBGE", "Escolas do cadastro de endereços do Censo 2022"],
      ["CNES", "Unidades de saúde do Ministério da Saúde"],
    ],
  },
];

/** Bases públicas usadas, agrupadas pelo que elas informam. */
export function Fontes({ intro }: { intro: string }) {
  return (
    <section className="sr-pitch-section" aria-labelledby="fontes">
      <div className="sr-pitch-head">
        <p className="sr-eyebrow">Dados públicos, com origem</p>
        <h2 id="fontes">Bases oficiais, com a fonte de cada dado</h2>
        <p className="sr-muted">
          {intro} <Link href="/fontes">Veja todas as fontes e quando cada uma foi atualizada</Link>.
        </p>
      </div>
      <div className="sr-pitch-sources">
        {GRUPOS.map((g, i) => (
          <Reveal key={g.tema} i={i} className="sr-pitch-source">
            <h3>
              <span className="sr-pitch-source-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">{g.icone}</svg>
              </span>
              {g.tema}
            </h3>
            <dl>
              {g.fontes.map(([nome, o]) => (
                <div key={nome + o}>
                  <dt>{nome}</dt>
                  <dd>{o}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function Passos({ titulo, passos }: { titulo: string; passos: readonly (readonly [string, string])[] }) {
  return (
    <section className="sr-pitch-section" aria-labelledby="comecar">
      <div className="sr-pitch-head">
        <p className="sr-eyebrow">Como começar</p>
        <h2 id="comecar">{titulo}</h2>
      </div>
      <ol className="sr-pitch-steps">
        {passos.map(([t, d], i) => (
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
  );
}

export function VejaMunicipio({ texto }: { texto: string }) {
  return (
    <section id="seu-municipio" className="sr-pitch-try" aria-labelledby="try">
      <div>
        <h2 id="try">Veja um município agora</h2>
        <p className="sr-muted">{texto}</p>
      </div>
      <MunicipalitySearch placeholder="Digite o município, ex.: Petrópolis" />
    </section>
  );
}

/** E-mail ou telefone comercial (SARACURA_CONTATO); sem ele, o e-mail de contato do domínio. */
const CONTATO = process.env.SARACURA_CONTATO?.trim() || CONTATO_EMAIL;
const CONTATO_HREF = CONTATO.includes("@") ? `mailto:${CONTATO}` : `tel:${CONTATO.replace(/[^\d+]/g, "")}`;

/** Fim das páginas de venda: leva ao formulário de contato, com o assunto já escolhido, e mostra o contato direto. */
export function Contato({ texto, assunto }: { texto: string; assunto: Assunto }) {
  return (
    <section id="contato" className="sr-cta sr-pitch-cta" aria-labelledby="contato-titulo">
      <div>
        <h2 id="contato-titulo">Fale com a gente</h2>
        <p className="sr-muted">{texto}</p>
      </div>
      <div className="sr-cta-actions">
        <Link href={`/contato?assunto=${assunto}`} className="sr-button">
          Escrever para o Saracura
        </Link>
        <a href={CONTATO_HREF}>{CONTATO}</a>
      </div>
    </section>
  );
}

/** Números do país, ao vivo: mostram que os dados já estão carregados antes de qualquer contrato. */
export async function Numeros() {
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
