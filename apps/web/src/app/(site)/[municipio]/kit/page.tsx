import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CopyLink } from "@/components/copy-link";
import { KitChecklist } from "@/components/kit-checklist";
import { NotConfigured } from "@/components/not-configured";
import { PrintButton } from "@/components/print-button";
import { getDisasters, getKitShelters, getMunicipality, getSnapshot, isConfigured } from "@/lib/data";
import { num } from "@/lib/format";
import { KIT_BASE, KIT_RISCO, kitPath, riscosDoMunicipio } from "@/lib/kit";
import { absUrl, pageMeta } from "@/lib/site";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { UF_NOME } from "@/lib/uf";

/*
 * Kit 72 horas do município. É a página para onde aponta o QR code do cartaz que a Defesa Civil gera no painel.
 * Só leituras já em cache (município, situação, histórico e abrigos publicados): a página fica na borda da
 * Cloudflare e o cartaz não gera nenhum processamento novo. O que a pessoa marca na lista fica no navegador dela.
 */

export async function generateMetadata({ params }: PageProps<"/[municipio]/kit">) {
  const { municipio } = await params;
  const m = await getMunicipality(municipio);
  if (!m) return { title: "Kit 72 horas" };
  return pageMeta({
    title: `Kit de emergência 72 horas em ${m.nome} (${m.uf})`,
    description: `O que ter em casa para passar 3 dias sem ajuda em ${m.nome} (${m.uf}): lista para marcar, itens para os riscos da cidade, abrigos e como receber os alertas da Defesa Civil por SMS.`,
    path: kitPath(m.slug),
  });
}

export default function KitPage(props: PageProps<"/[municipio]/kit">) {
  return (
    <main className="sr-page sr-kit">
      <Suspense fallback={<p className="sr-muted">Carregando o kit…</p>}>
        <Kit params={props.params} />
      </Suspense>
    </main>
  );
}

async function Kit({ params }: Pick<PageProps<"/[municipio]/kit">, "params">) {
  const { municipio } = await params;
  if (!isConfigured()) return <NotConfigured />;
  const m = await getMunicipality(municipio);
  if (!m) notFound();
  const [s, h, abrigos] = await Promise.all([
    getSnapshot(m.ibge_code),
    getDisasters(m.ibge_code),
    getKitShelters(m.ibge_code),
  ]);
  const riscos = riscosDoMunicipio(s, h);
  const grupos = [...KIT_BASE, ...riscos.map((r) => KIT_RISCO[r])];
  const url = absUrl(kitPath(m.slug));

  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          ["Brasil agora", absUrl("/")],
          [UF_NOME[m.uf] ?? m.uf, absUrl(`/estado/${m.uf.toLowerCase()}`)],
          [m.nome, absUrl(`/${m.slug}`)],
          ["Kit 72 horas", url],
        ])}
      />
      <header className="sr-mun-header">
        <div>
          <p className="sr-eyebrow">
            <Link href={`/${m.slug}`}>
              {m.nome} ({m.uf})
            </Link>{" "}
            › Kit 72 horas
          </p>
          <h1>Kit de emergência para 72 horas</h1>
          <p className="sr-lead">
            Num desastre, a ajuda pode levar até 3 dias para chegar a todo mundo. Com este kit pronto, sua família passa
            esse tempo em casa ou no abrigo sem depender de ninguém.
          </p>
        </div>
        <div className="sr-actions sr-no-print">
          <PrintButton>Imprimir a lista</PrintButton>
          <CopyLink />
        </div>
      </header>

      {riscos.length > 0 && (
        <section className="sr-card" aria-labelledby="riscos">
          <h2 id="riscos">Riscos de {m.nome}</h2>
          <ul className="sr-kit-riscos">
            {riscos.map((r) => (
              <li key={r}>
                <strong>{KIT_RISCO[r].titulo}.</strong> {KIT_RISCO[r].resumo}
              </li>
            ))}
          </ul>
          <p className="sr-small sr-muted">
            Pelo mapeamento de áreas de risco do Serviço Geológico do Brasil e pelo histórico de desastres do Atlas
            Digital (Ministério da Integração). Os itens desses riscos já entraram na lista abaixo.
          </p>
        </section>
      )}

      <section className="sr-card" aria-labelledby="lista">
        <h2 id="lista">Monte o seu kit</h2>
        <p className="sr-small sr-muted sr-no-print">
          Marque o que você já tem. Fica guardado só neste aparelho: nada é enviado.
        </p>
        <KitChecklist chave={m.slug} grupos={grupos} />
      </section>

      {riscos.some((r) => KIT_RISCO[r].sinais) && (
        <div className="sr-grid-2">
          {riscos.map((r) => (
            <section key={r} className="sr-card" aria-labelledby={`sinais-${r}`}>
              <h2 id={`sinais-${r}`}>{r === "deslizamento" ? "Sinais de que a terra vai descer" : KIT_RISCO[r].titulo}</h2>
              <ul className="sr-list">
                {KIT_RISCO[r].sinais?.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <section className="sr-card" aria-labelledby="abrigos">
        <h2 id="abrigos">Abrigos</h2>
        {abrigos.length === 0 ? (
          <p className="sr-muted">
            A Defesa Civil de {m.nome} ainda não publicou abrigos nesta página. Numa emergência, ligue 199 e siga a
            orientação das equipes.
          </p>
        ) : (
          <ul className="sr-kit-abrigos">
            {abrigos.map((a) => (
              <li key={a.id}>
                <strong>{a.nome}</strong>
                {a.endereco && <span className="sr-block">{a.endereco}</span>}
                <span className="sr-small sr-muted">
                  {a.capacidade ? `${num(a.capacidade)} vagas · ` : ""}
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lon}#map=17/${a.lat}/${a.lon}`}
                    target="_blank"
                    rel="noopener"
                  >
                    Ver no mapa
                  </a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="sr-card sr-kit-sms" aria-labelledby="alertas">
        <h2 id="alertas">Receba os alertas da Defesa Civil</h2>
        <p>
          Mande um SMS com o <strong>CEP</strong> da sua casa para o número <strong className="sr-kit-num">40199</strong>.
          É de graça. Você pode cadastrar mais de um CEP (trabalho, escola, casa de parentes).
        </p>
        <p className="sr-small sr-muted">
          Os celulares também recebem os alertas de risco extremo da Defesa Civil Alerta na tela, sem cadastro, em
          quem está na área afetada.
        </p>
        <dl className="sr-kit-fones">
          <div>
            <dt>Defesa Civil</dt>
            <dd>199</dd>
          </div>
          <div>
            <dt>Bombeiros</dt>
            <dd>193</dd>
          </div>
          <div>
            <dt>SAMU</dt>
            <dd>192</dd>
          </div>
        </dl>
      </section>

      <p className="sr-small sr-muted">
        Situação de agora, chuva e áreas de risco: <Link href={`/${m.slug}`}>{m.nome} no Saracura</Link>. Informação
        de apoio, não substitui as orientações oficiais.
      </p>
    </>
  );
}
