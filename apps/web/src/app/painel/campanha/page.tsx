import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { CampaignPoster } from "@/components/campaign-poster";
import { MunicipioSwitch } from "@/components/municipio-switch";
import { EmbedCode } from "@/components/river-section";
import { getDisasters, getSnapshot } from "@/lib/data";
import { num } from "@/lib/format";
import { kitPath, riscosDoMunicipio } from "@/lib/kit";
import { painelContext, rpc } from "@/lib/painel";
import { absUrl } from "@/lib/site";
import type { OrgKit, OrgOverview } from "@/lib/types";
import { publicarAbrigosKit } from "../actions";

export const metadata: Metadata = { title: "Material de campanha" };

export default function CampanhaPage(props: PageProps<"/painel/campanha">) {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando…</p>}>
      <Campanha searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * Material de campanha do Kit 72 horas: a equipe escolhe os abrigos que aparecem na página pública e gera o cartaz
 * com QR code no navegador. O QR aponta para a página pública do kit, que já existe e fica em cache: gerar o
 * cartaz não grava nada nem processa nada no servidor.
 */
async function Campanha({ searchParams }: Pick<PageProps<"/painel/campanha">, "searchParams">) {
  const { m } = await searchParams;
  const { db, org } = await painelContext("/painel/campanha");
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;
  const o = await rpc<OrgOverview>(db, "org_overview", { p_org: org.id });
  const muns = o?.municipios ?? [];
  if (muns.length === 0)
    return <p className="sr-empty">Nenhum município ligado ao seu cliente ainda.</p>;
  const atual = muns.find((x) => x.slug === m) ?? muns[0];
  const [kit, snap, hist] = await Promise.all([
    rpc<OrgKit>(db, "org_kit", { p_org: org.id, p_ibge: atual.ibge }),
    getSnapshot(atual.ibge),
    getDisasters(atual.ibge),
  ]);
  const abrigos = kit?.abrigos ?? [];
  const publicados = abrigos.filter((a) => a.no_kit);
  const url = absUrl(kitPath(atual.slug));

  return (
    <>
      <header className="sr-painel-head sr-no-print">
        <div>
          <p className="sr-eyebrow">Preparar</p>
          <h1>Material de campanha</h1>
          <p className="sr-muted">
            Cartaz do Kit 72 horas com QR code para a página pública de {atual.nome}, com a lista completa, os abrigos e
            o cadastro de alertas por SMS.
          </p>
        </div>
        <div className="sr-actions">
          {muns.length > 1 && (
            <MunicipioSwitch
              base="/painel/campanha"
              current={atual.slug}
              options={muns.map((x) => ({ slug: x.slug, label: `${x.nome} (${x.uf})` }))}
            />
          )}
          <Link href={kitPath(atual.slug)} className="sr-button sr-button-ghost" target="_blank">
            Abrir a página do kit
          </Link>
        </div>
      </header>

      <section className="sr-card sr-no-print" aria-labelledby="abrigos-kit">
        <h2 id="abrigos-kit">1. Abrigos na página do kit</h2>
        {abrigos.length === 0 ? (
          <p className="sr-muted">
            Nenhum abrigo cadastrado em {atual.nome}. Cadastre em <Link href="/painel/locais">Locais e abrigos</Link> e
            volte aqui para publicar.
          </p>
        ) : (
          <ActionForm
            action={publicarAbrigosKit}
            submit="Salvar abrigos do kit"
            readOnly={!kit?.pode_editar}
          >
            <input type="hidden" name="org" value={org.id} />
            <input type="hidden" name="ibge" value={atual.ibge} />
            <p className="sr-small sr-muted">
              Os marcados aparecem para todo mundo na página do kit e no cartaz (nome, endereço, vagas e posição no
              mapa). A página pública se atualiza em até 5 minutos.
              {!kit?.pode_editar && " Só admin ou coordenador muda esta lista."}
            </p>
            <div className="sr-check-list">
              {abrigos.map((a) => (
                <label key={a.id} className="sr-check">
                  <input
                    type="checkbox"
                    name="abrigo"
                    value={a.id}
                    defaultChecked={a.no_kit}
                    disabled={!kit?.pode_editar}
                  />
                  <span>
                    <strong>{a.nome}</strong>
                    <span className="sr-small sr-muted">
                      {a.endereco ? ` · ${a.endereco}` : ""}
                      {a.capacidade ? ` · ${num(a.capacidade)} vagas` : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </ActionForm>
        )}
      </section>

      <section className="sr-card sr-campaign-card" aria-labelledby="cartaz">
        <h2 id="cartaz" className="sr-no-print">
          2. Cartaz
        </h2>
        <p className="sr-small sr-muted sr-no-print">
          Montado aqui no navegador. Para PDF, escolha “Salvar como PDF” na janela de impressão. O QR code leva a{" "}
          <a href={url} target="_blank" rel="noopener">
            {url.replace(/^https?:\/\//, "")}
          </a>
          , que já mostra os abrigos publicados acima.
        </p>
        <CampaignPoster
          url={url}
          municipio={`${atual.nome} (${atual.uf})`}
          orgao={o?.org.nome ?? org.nome}
          abrigos={publicados.map(({ id, nome, endereco }) => ({ id, nome, endereco }))}
          riscos={riscosDoMunicipio(snap, hist)}
        />
      </section>

      <section className="sr-card sr-no-print" aria-labelledby="site">
        <h2 id="site">3. No site da prefeitura</h2>
        <p className="sr-small">
          Link do kit para redes sociais e WhatsApp: <code>{url}</code>
        </p>
        <EmbedCode slug={atual.slug} aberto />
      </section>
    </>
  );
}
