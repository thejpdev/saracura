import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Para prefeituras e empresas",
  description: "O painel completo do Saracura: alertas por setor, plano de contingência, ocorrências e relatório para o S2iD.",
};

/** E-mail ou telefone comercial, definido no .env (SARACURA_CONTATO). */
const CONTATO = process.env.SARACURA_CONTATO?.trim();

const PREFEITURA = [
  ["Alertas por setor", "Você define os limiares de cada setor e recebe aviso por e-mail ou WhatsApp quando um deles muda de nível."],
  ["Plano de contingência vivo", "O checklist do plano por nível, com responsáveis, abrigos e contatos, acionado direto da sala de situação."],
  ["Registro da ocorrência", "Linha do tempo do evento: o que aconteceu, quem fez o quê e quando. Tudo auditado."],
  ["Relatório pronto", "Relatório pós-evento em PDF e pacote de documentos para pedir reconhecimento no S2iD."],
  ["Suas áreas e sensores", "Corrija a setorização do SGB, desenhe áreas novas e ligue os pluviômetros da prefeitura."],
] as const;

const EMPRESA = [
  ["Seus ativos no mapa", "Importe a planilha de endereços: fábricas, lojas, subestações, trechos de rodovia."],
  ["Alerta por ativo", "Saiba quais ativos estão perto de setor de risco e sob chuva forte, antes do problema."],
  ["Relatório de risco físico", "Exposição de cada ativo para seguro, auditoria e conselho."],
] as const;

export default function ParaPrefeiturasPage() {
  return (
    <main className="sr-page">
      <header className="sr-hero">
        <p className="sr-eyebrow">Painel completo</p>
        <h1>Do alerta ao relatório, no mesmo lugar.</h1>
        <p className="sr-lead">
          A página pública mostra a situação. O painel da Defesa Civil diz o que fazer, avisa quem precisa saber e guarda
          o registro de tudo, pronto para o S2iD.
        </p>
        <div className="sr-cta-actions">
          <a href="#contato" className="sr-button">
            Quero testar no meu município
          </a>
          <Link href="/" className="sr-button sr-button-ghost">
            Ver a situação do Brasil agora
          </Link>
        </div>
      </header>

      <section aria-labelledby="pref">
        <h2 id="pref">Para Defesa Civil e prefeituras</h2>
        <div className="sr-features">
          {PREFEITURA.map(([t, d]) => (
            <div key={t} className="sr-card">
              <h3>{t}</h3>
              <p className="sr-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="emp">
        <h2 id="emp">Para empresas</h2>
        <div className="sr-features">
          {EMPRESA.map(([t, d]) => (
            <div key={t} className="sr-card">
              <h3>{t}</h3>
              <p className="sr-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="sr-card" aria-labelledby="como">
        <h2 id="como">Como contratar</h2>
        <ul className="sr-checks">
          <li>Seu município já está no Saracura: o painel abre populado, sem implantação.</li>
          <li>Valor anual pensado para caber em dispensa de licitação (Lei 14.133).</li>
          <li>Também por consórcio intermunicipal ou contrato de teste de solução inovadora (CPSI).</li>
          <li>Piloto acompanhado de 4 semanas, rodando em paralelo à rotina da Defesa Civil.</li>
        </ul>
      </section>

      <section id="contato" className="sr-cta" aria-labelledby="contato-titulo">
        <div>
          <h2 id="contato-titulo">Fale com a gente</h2>
          <p className="sr-muted">
            Estamos escolhendo os municípios do piloto. Escreva com o nome do município e um contato da Defesa Civil.
          </p>
        </div>
        <p className="sr-contact">
          {CONTATO ? <strong>{CONTATO}</strong> : <span className="sr-muted">Canal de contato em definição.</span>}
        </p>
      </section>
    </main>
  );
}
