import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { TIPO_LOCAL } from "@/components/place-list";
import { dateTime, num } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import type { OrgPlaces, PlaceKind } from "@/lib/types";
import { apagarLocal, salvarLocal } from "../actions";

export const metadata: Metadata = { title: "Locais e abrigos" };

const TIPOS: PlaceKind[] = ["abrigo", "saude", "escola", "outro"];
type Proprio = OrgPlaces["proprios"][number];

export default function LocaisPage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando os locais…</p>}>
      <Locais />
    </Suspense>
  );
}

function LocalFields({ orgId, p }: { orgId: string; p?: Proprio }) {
  return (
    <>
      <input type="hidden" name="org" value={orgId} />
      {p && <input type="hidden" name="id" value={p.id} />}
      <label>
        Nome
        <input name="nome" required defaultValue={p?.nome} placeholder="Ex.: Ginásio Municipal" />
      </label>
      <label>
        Tipo
        <select name="tipo" defaultValue={p?.tipo ?? "abrigo"}>
          {TIPOS.map((t) => (
            <option key={t} value={t}>
              {TIPO_LOCAL[t]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Localização
        <input
          name="posicao"
          required
          inputMode="decimal"
          defaultValue={p ? `${p.lat}, ${p.lon}` : undefined}
          placeholder="-15.2471, -40.2570"
          aria-describedby="posicao-dica"
        />
      </label>
      <label>
        <span>
          Capacidade <span className="sr-muted">(pessoas)</span>
        </span>
        <input name="capacidade" inputMode="numeric" defaultValue={p?.capacidade ?? undefined} />
      </label>
      <label>
        <span>
          Descrição <span className="sr-muted">(opcional)</span>
        </span>
        <input name="subtipo" defaultValue={p?.subtipo ?? undefined} placeholder="Ex.: Igreja, Escola estadual" />
      </label>
      <label>
        <span>
          Endereço <span className="sr-muted">(opcional)</span>
        </span>
        <input name="endereco" defaultValue={p?.endereco ?? undefined} />
      </label>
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

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Locais monitorados</p>
          <h1>Locais e abrigos</h1>
          <p className="sr-muted">
            Escolas e unidades de saúde entram sozinhas, das bases públicas. Aqui a equipe cadastra os abrigos e outros
            locais que importam numa emergência. Quando um setor sobe de nível, os locais dentro dele ou a até 100 m
            aparecem na sala de situação e no e-mail de aviso. Os locais da equipe só aparecem no painel.
          </p>
        </div>
      </header>

      <section className="sr-card" aria-labelledby="proprios">
        <h2 id="proprios">
          {c.proprios.length === 0
            ? "Nenhum local cadastrado pela equipe"
            : `${c.proprios.length} ${c.proprios.length === 1 ? "local cadastrado" : "locais cadastrados"}`}
        </h2>
        {c.proprios.length === 0 ? (
          <p className="sr-muted">Comece pelos abrigos: ginásios, escolas e igrejas que recebem famílias desalojadas.</p>
        ) : (
          <ul className="sr-contact-list">
            {c.proprios.map((p) => (
              <li key={p.id}>
                <div>
                  <strong>{p.nome}</strong>
                  <span className="sr-muted"> · {p.subtipo ?? TIPO_LOCAL[p.tipo]}</span>
                  <p className="sr-small sr-muted">
                    {[
                      p.capacidade != null && `${num(p.capacidade)} pessoas`,
                      p.endereco,
                      `${p.municipio} (${p.uf})`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <span className={`sr-place-kind ${p.em_setor ? "is-risco" : ""}`}>
                  {p.em_setor ? "Em setor de risco" : "Fora dos setores"}
                </span>
                {c.pode_editar && (
                  <details className="sr-contact-edit">
                    <summary className="sr-small">Editar</summary>
                    <ActionForm action={salvarLocal} submit="Salvar" className="sr-form sr-form-grid">
                      <LocalFields orgId={org.id} p={p} />
                    </ActionForm>
                    <form action={apagarLocal}>
                      <input type="hidden" name="org" value={org.id} />
                      <input type="hidden" name="id" value={p.id} />
                      <button type="submit" className="sr-link-button sr-small sr-danger">
                        Apagar {p.nome}
                      </button>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {c.pode_editar && (
        <section className="sr-card" aria-labelledby="novo">
          <h2 id="novo">Cadastrar local</h2>
          <p className="sr-small sr-muted" id="posicao-dica">
            No Google Maps, clique com o botão direito no local e clique nos números que aparecem no topo do menu: eles
            são copiados. Cole aqui. O link do lugar no Google Maps também serve.
          </p>
          <ActionForm action={salvarLocal} submit="Cadastrar" className="sr-form sr-form-grid">
            <LocalFields orgId={org.id} />
          </ActionForm>
        </section>
      )}

      <section className="sr-card" aria-labelledby="publicos">
        <h2 id="publicos">Das bases públicas</h2>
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
                  <td>{m.atualizado_em ? dateTime(m.atualizado_em) : <span className="sr-muted">ainda não carregado</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sr-small sr-muted">
          Unidades de saúde do CNES (Ministério da Saúde), recarregadas todo mês. Escolas do cadastro de endereços do
          Censo 2022 (IBGE). Ficam de fora os consultórios e laboratórios, e as unidades sem localização exata.
        </p>
      </section>
    </>
  );
}
