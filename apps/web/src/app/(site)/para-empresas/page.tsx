import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Contato, Fontes, Numeros, Passos, type Recurso, Recursos, VejaMunicipio } from "@/components/pitch-blocks";
import { absUrl, pageMeta } from "@/lib/site";
import { JsonLd, productLd } from "@/components/json-ld";

export const metadata: Metadata = pageMeta({
  title: "Para empresas",
  description:
    "Ativos da empresa no mapa de risco do Saracura: quais estão perto de setores de risco e com chuva forte, com aviso por e-mail.",
  path: "/para-empresas",
});

/* Cada frase descreve o que já funciona no painel; confira no código antes de mudar (ver AGENTS.md). */
const RECURSOS: Recurso[] = [
  {
    titulo: "Seus ativos no mapa",
    texto:
      "Lojas, centros de distribuição, obras e subestações cadastrados um a um ou por planilha (nome, latitude e longitude), com prévia antes de importar e o erro de cada linha que ficou de fora.",
    icone: <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" />,
    destaque: true,
  },
  {
    titulo: "Qualquer município do país",
    texto:
      "Ao cadastrar um ativo num município novo, a empresa passa a acompanhá-lo: setores de risco, chuva, rios e previsão daquele lugar entram no painel.",
    icone: <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" />,
  },
  {
    titulo: "Raio de 500 metros",
    texto:
      "Um ativo conta para um setor de risco quando está dentro dele ou a até 500 m da borda: acesso, energia e equipe já sentem um deslizamento ali perto.",
    icone: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h9" />,
  },
  {
    titulo: "Aviso por e-mail",
    texto:
      "Quando um setor sobe de nível, quem escolheu aquele nível recebe o e-mail com os ativos dentro ou perto dele. Cada pessoa escolhe os níveis que quer receber.",
    icone: <path d="M3 6h18v12H3zM3 7l9 6 9-6" />,
    destaque: true,
  },
  {
    titulo: "Sala de situação",
    texto:
      "O mapa de cada município com os setores no nível de agora, os seus ativos marcados, a chuva medida, o nível dos rios e a previsão.",
    icone: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  },
  {
    titulo: "Histórico de desastres",
    texto:
      "Para cada município, os desastres registrados desde 1991, os tipos mais frequentes e os meses de mais risco de chuva forte, na página pública.",
    icone: <path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />,
  },
  {
    titulo: "Previsão em milímetros",
    texto: "A chuva esperada em cada período e nas próximas 24 e 72 horas, pelo modelo do ECMWF.",
    icone: <path d="M7 18a4 4 0 0 1-.6-8 6 6 0 0 1 11.5 1.5A3.5 3.5 0 0 1 17.5 18zM9 21l1-2M13 21l1-2" />,
  },
  {
    titulo: "Registro de cada evento",
    texto:
      "Ocorrência com linha do tempo, checklist do plano por nível, anotações e fotos de campo tiradas pelo celular.",
    icone: <path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />,
  },
  {
    titulo: "Equipe e permissões",
    texto: "Convite por e-mail e quatro papéis, de administrador a somente leitura. Toda mudança fica registrada.",
    icone: <path d="M16 20v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 20v-1a3 3 0 0 0-2-2.8M17 5.2a3 3 0 0 1 0 5.6" />,
    destaque: true,
  },
];

const PASSOS = [
  ["Criamos o acesso da empresa", "Você recebe o convite por e-mail e chama a sua equipe."],
  ["Você importa a planilha de ativos", "Nome, latitude e longitude. A prévia mostra o que entra antes de gravar."],
  ["Os municípios entram sozinhos", "Cada município com ativo passa a ser acompanhado, com os dados públicos já carregados."],
  ["Quem precisa recebe o aviso", "Escolha as pessoas e os níveis de cada uma: atenção, alerta ou alerta máximo."],
] as const;

export default function ParaEmpresasPage() {
  return (
    <main className="sr-page sr-pitch">
      <JsonLd data={productLd({ url: absUrl("/para-empresas"), publico: "Empresas com operação exposta à chuva", descricao: "O Saracura cruza os endereços da operação da empresa com os setores de risco do Serviço Geológico do Brasil, a chuva medida e os avisos oficiais, em qualquer município do país, e avisa a equipe quando o nível sobe." })} />
      <header className="sr-pitch-hero sr-pitch-hero-dark">
        <div className="sr-pitch-hero-text">
          <p className="sr-eyebrow">Para empresas</p>
          <h1>Saiba quais dos seus ativos estão perto de uma área de risco quando a chuva aperta.</h1>
          <p className="sr-lead">
            O Saracura cruza os endereços da sua operação com os setores de risco do Serviço Geológico do Brasil, a chuva
            medida e os avisos oficiais, em qualquer município do país, e avisa a sua equipe quando o nível sobe.
          </p>
          <div className="sr-cta-actions">
            <Link href="/contato?assunto=empresa" className="sr-button">
              Quero acompanhar meus ativos
            </Link>
            <a href="#seu-municipio" className="sr-button sr-button-ghost">
              Ver um município agora
            </a>
          </div>
        </div>
        <Raio />
      </header>

      <Suspense fallback={null}>
        <Numeros />
      </Suspense>

      <Recursos eyebrow="O que o painel entrega" titulo="Do endereço do ativo ao aviso da equipe" recursos={RECURSOS} />
      <Fontes intro="Os mesmos dados públicos que a Defesa Civil usa, com a origem de cada número." />
      <Passos titulo="Da planilha ao painel em uso" passos={PASSOS} />
      <VejaMunicipio texto="A página pública de cada município mostra os setores de risco, a chuva, os avisos e o histórico de desastres, sem cadastro." />
      <Contato assunto="empresa" texto="Escreva com o nome da empresa e quantos ativos quer acompanhar. Mostramos o painel com os seus endereços." />
    </main>
  );
}

/** Ilustração da regra dos 500 m: um setor de risco, a faixa de 500 m e três ativos. */
function Raio() {
  return (
    <figure className="sr-raio">
      <svg viewBox="0 0 360 280" role="img" aria-labelledby="raio-t">
        <title id="raio-t">
          Um setor de risco com a faixa de 500 metros em volta: o ativo dentro do setor e o ativo a 300 metros contam; o
          ativo a 900 metros não conta.
        </title>
        <path
          className="sr-raio-faixa"
          d="M96 58 C150 22 238 30 270 76 C306 128 292 196 236 222 C178 250 98 238 70 186 C44 138 50 88 96 58 Z"
        />
        <path
          className="sr-raio-setor"
          d="M126 92 C162 68 222 74 240 106 C258 140 246 180 212 194 C176 208 128 200 112 168 C98 138 100 110 126 92 Z"
        />
        <g className="sr-raio-pin is-in" transform="translate(176 140)">
          <circle r="9" />
        </g>
        <g className="sr-raio-pin is-in" transform="translate(276 160)">
          <circle r="9" />
        </g>
        <g className="sr-raio-pin is-out" transform="translate(326 248)">
          <circle r="9" />
        </g>
      </svg>
      <figcaption>
        <span className="sr-raio-key is-setor">Setor de risco em alerta</span>
        <span className="sr-raio-key is-faixa">Até 500 m da borda</span>
        <span className="sr-raio-key is-in">Ativo que entra no aviso</span>
        <span className="sr-raio-key is-out">Ativo fora da faixa</span>
      </figcaption>
    </figure>
  );
}
