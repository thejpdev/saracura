import { ConfirmButton } from "@/components/modal";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { KindIcon } from "@/components/kind-icon";
import { LevelBadge } from "@/components/level-badge";
import { PlaceForm } from "@/components/place-form";
import { PlaceImport } from "@/components/place-import";
import { TIPO_LOCAL } from "@/components/place-list";
import { dateTime, num } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import type { OrgPlaces } from "@/lib/types";
import { apagarLocal } from "../actions";

export const metadata: Metadata = { title: "Locais e abrigos" };

type Proprio = OrgPlaces["proprios"][number];

export default function LocaisPage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando os locais…</p>}>
      <Locais />
    </Suspense>
  );
}

/** "No setor de inundação" / "A 320 m do setor de deslizamento" / "Longe dos setores mapeados" */
function SetorDoLocal({ p }: { p: Proprio }) {
  if (!p.setor) return <span className="sr-chip">Fora dos setores mapeados (a mais de {p.raio_m} m)</span>;
  const tipo = (p.setor.tipologia ?? "risco").toLowerCase();
  return (
    <>
      <span className="sr-small sr-muted">
        {p.setor.dentro ? "No setor de " : `A ${num(p.setor.distancia_m)} m do setor de `}
        <Link href={`/setor/${p.setor.id}`}>{tipo}</Link>
      </span>
      <LevelBadge level={p.setor.nivel} />
    </>
  );
}

async function Locais() {
  const { db, org } = await painelContext("/painel/locais");
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;
  const c = await rpc<OrgPlaces>(db, "org_places", { p_org: org.id });
  if (!c)
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar os locais agora.
      </p>
    );
  const municipios = c.publicos.map((m) => ({ nome: m.municipio, uf: m.uf }));
  const vagas = c.proprios.filter((p) => p.tipo === "abrigo").reduce((s, p) => s + (p.capacidade ?? 0), 0);
  const emRisco = c.proprios.filter((p) => p.setor && p.setor.nivel !== "normal").length;
  const perto = c.proprios.filter((p) => p.setor).length;

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Locais monitorados</p>
          <h1>{c.empresa ? "Ativos e locais" : "Locais e abrigos"}</h1>
          <p className="sr-muted">
            {c.empresa
              ? "Fábricas, lojas, centros de distribuição e outros ativos da empresa. Um ativo conta para um setor de risco quando está dentro dele ou a até 500 m; quando esse setor sobe de nível, o ativo aparece na sala de situação e no e-mail de aviso. Só a sua equipe vê."
              : "Abrigos e locais importantes da sua equipe. Quando o setor de um deles sobe de nível, ele aparece na sala de situação e no e-mail de aviso. Só a equipe vê estes locais."}
          </p>
        </div>
      </header>

      {c.pode_editar && (
        <div className="sr-add-row">
          <details className="sr-add" open={c.proprios.length === 0 || undefined}>
            <summary className="sr-button">＋ {c.empresa ? "Cadastrar ativo" : "Cadastrar local"}</summary>
            <div className="sr-add-panel">
              <h2>{c.empresa ? "Novo ativo" : "Novo local"}</h2>
              <PlaceForm orgId={org.id} municipios={municipios} empresa={c.empresa} />
            </div>
          </details>
          <details className="sr-add">
            <summary className="sr-button sr-button-ghost">Importar planilha</summary>
            <div className="sr-add-panel">
              <h2>Importar de uma planilha</h2>
              <PlaceImport orgId={org.id} empresa={c.empresa} />
            </div>
          </details>
        </div>
      )}

      <section className="sr-card sr-list-card" aria-labelledby="proprios">
        <div className="sr-list-head">
          <h2 id="proprios">
            {c.empresa ? "Ativos e locais da empresa" : "Locais da equipe"} <span className="sr-count">{c.proprios.length}</span>
          </h2>
          {vagas > 0 && <span className="sr-chip">{num(vagas)} vagas em abrigos</span>}
          {perto > 0 && (
            <span className="sr-chip">
              {num(perto)} perto de setor de risco{emRisco > 0 && `, ${num(emRisco)} em atenção ou acima agora`}
            </span>
          )}
        </div>
        {c.proprios.length === 0 ? (
          <p className="sr-list-empty">
            Nenhum local ainda. Comece pelos abrigos: ginásios, escolas e igrejas que recebem famílias desalojadas.
          </p>
        ) : (
          <ul className="sr-rows">
            {c.proprios.map((p) => {
              const linha = (
                <>
                  <KindIcon tipo={p.tipo} />
                  <span className="sr-row-main">
                    <span className="sr-row-title">{p.nome}</span>
                    <span className="sr-row-sub">
                      {[
                        p.subtipo ?? TIPO_LOCAL[p.tipo],
                        p.capacidade != null && `${num(p.capacidade)} pessoas`,
                        p.endereco,
                        c.publicos.length > 1 && `${p.municipio} (${p.uf})`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="sr-row-meta">
                    <SetorDoLocal p={p} />
                  </span>
                </>
              );
              return (
                <li key={p.id}>
                  {c.pode_editar ? (
                    <details className="sr-item">
                      <summary>
                        {linha}
                        <span className="sr-row-edit">Editar</span>
                      </summary>
                      <div className="sr-row-panel">
                        <PlaceForm orgId={org.id} municipios={municipios} place={p} empresa={c.empresa} />
                        <form action={apagarLocal} className="sr-row-danger">
                          <input type="hidden" name="org" value={org.id} />
                          <input type="hidden" name="id" value={p.id} />
                          <ConfirmButton
                            className="sr-link-button sr-small sr-danger"
                            confirma={{
                              titulo: `Apagar ${p.nome}?`,
                              mensagem: "O local sai do mapa e das listas da equipe. Não dá para desfazer.",
                              botao: "Apagar o local",
                              perigo: true,
                            }}
                          >
                            Apagar {p.nome}
                          </ConfirmButton>
                        </form>
                      </div>
                    </details>
                  ) : (
                    <div className="sr-row-line">{linha}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="sr-card" aria-labelledby="publicos">
        <h2 id="publicos">Escolas e unidades de saúde</h2>
        <p className="sr-small sr-muted">
          Entram sozinhas, das bases públicas, e aparecem nas páginas dos setores. Unidades de saúde do CNES (Ministério
          da Saúde), recarregadas todo mês; escolas do cadastro de endereços do Censo 2022 (IBGE). Ficam de fora
          consultórios, clínicas particulares, cursos livres e locais sem localização exata.
        </p>
        <div className="sr-table-wrap">
          <table className="sr-table">
            <thead>
              <tr>
                <th scope="col">Município</th>
                <th scope="col" className="sr-num">
                  Escolas
                </th>
                <th scope="col" className="sr-num">
                  Unidades de saúde
                </th>
                <th scope="col">Atualizado</th>
              </tr>
            </thead>
            <tbody>
              {c.publicos.map((m) => (
                <tr key={`${m.municipio}-${m.uf}`}>
                  <td>
                    {m.municipio} ({m.uf})
                  </td>
                  <td className="sr-num">{num(m.escolas)}</td>
                  <td className="sr-num">{num(m.saude)}</td>
                  <td>
                    {m.atualizado_em ? dateTime(m.atualizado_em) : <span className="sr-muted">ainda não carregado</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
