import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NotificacoesAparelho } from "@/components/notificacoes-equipe";
import { num } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import type { AparelhoPush, InscritosMunicipio } from "@/lib/types";

export const metadata: Metadata = { title: "Notificações" };

export default function NotificacoesPage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando as notificações…</p>}>
      <Notificacoes />
    </Suspense>
  );
}

async function Notificacoes() {
  const { db, org } = await painelContext("/painel/notificacoes");
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;
  // antes da migration 39 as funções não existem: a tela explica em vez de quebrar
  const [aparelhos, inscritos] = await Promise.all([
    rpc<AparelhoPush[]>(db, "push_equipe_minhas", { p_org: org.id }),
    rpc<InscritosMunicipio[]>(db, "org_push_inscritos", { p_org: org.id }),
  ]);

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Notificações</p>
          <h1>Avisos no celular e no computador</h1>
          <p className="sr-muted">
            Receba na tela do aparelho, mesmo com o Saracura fechado, quando algo mudar nos municípios de {org.nome}.
            Cada pessoa escolhe os próprios avisos, em cada aparelho. Os e-mails de{" "}
            <Link href="/painel/contatos">Quem recebe os avisos</Link> continuam como estão.
          </p>
        </div>
      </header>

      {aparelhos === null ? (
        <p className="sr-empty" role="alert">
          As notificações ainda não estão disponíveis neste banco. Peça ao responsável para aplicar a atualização mais
          recente.
        </p>
      ) : (
        <NotificacoesAparelho org={org.id} aparelhos={aparelhos} />
      )}

      {inscritos && inscritos.length > 0 && <Moradores lista={inscritos} />}
    </>
  );
}

function Moradores({ lista }: { lista: InscritosMunicipio[] }) {
  const total = lista.reduce((s, m) => s + m.inscritos, 0);
  return (
    <section className="sr-card" aria-labelledby="moradores">
      <div className="sr-row">
        <h2 id="moradores">Moradores que recebem alertas</h2>
        <p className="sr-muted sr-small">
          {num(total)} {total === 1 ? "aparelho" : "aparelhos"} no total
        </p>
      </div>
      <p className="sr-small sr-muted">
        Quem toca em <strong>Receber alertas</strong> na página pública do município é avisado no aparelho quando a
        cidade entra em alerta ou alerta máximo. Não pedimos nome nem contato, por isso aqui aparece só a contagem.
        Para aumentar o alcance, divulgue o link da página do município ou o cartaz do{" "}
        <Link href="/painel/campanha">material de campanha</Link>.
      </p>
      <ul className="sr-inscritos">
        {lista.map((m) => (
          <li key={m.ibge}>
            <a href={`/${m.slug}`} target="_blank" rel="noopener">
              {m.nome} <span className="sr-muted">{m.uf}</span>
            </a>
            <span className="sr-inscritos-num">
              <strong>{num(m.inscritos)}</strong>{" "}
              <span className="sr-muted sr-small">{m.inscritos === 1 ? "aparelho" : "aparelhos"}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
