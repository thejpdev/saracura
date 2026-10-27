import { LEVEL_HINT } from "@saracura/core";
import Link from "next/link";
import { Suspense } from "react";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { getMyOrgs, pickOrg, requireUser, userClient } from "@/lib/auth";
import { compact, mm, num, pct } from "@/lib/format";
import type { OrgOverview } from "@/lib/types";

export default function PainelPage(props: PageProps<"/painel">) {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando o painel…</p>}>
      <Inicio searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Inicio({ searchParams }: Pick<PageProps<"/painel">, "searchParams">) {
  await requireUser();
  const { senha } = await searchParams;
  const db = await userClient();
  const org = await pickOrg(await getMyOrgs(db));

  if (!org) {
    return (
      <div className="sr-empty" role="status">
        <p>
          <strong>Sua conta ainda não está ligada a nenhum cliente.</strong> Peça ao administrador da sua equipe um
          convite, ou fale com a gente em <Link href="/para-prefeituras">Para prefeituras</Link>.
        </p>
      </div>
    );
  }

  const { data, error } = await db.rpc("org_overview", { p_org: org.id });
  if (error || !data) {
    console.error(error);
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar o painel agora. Recarregue a página em alguns segundos.
      </p>
    );
  }
  const o = data as OrgOverview;
  const muns = o.municipios;
  const emNivel = muns.filter((m) => m.nivel !== "normal");
  const pessoasEmNivel = muns.reduce((s, m) => s + m.pessoas_em_nivel, 0);
  const setoresEmNivel = muns.reduce((s, m) => s + m.setores_em_nivel, 0);
  const pessoas = muns.reduce((s, m) => s + m.pessoas, 0);
  const avisos = muns.filter((m) => m.avisos > 0).length;

  return (
    <>
      {senha === "ok" && (
        <p className="sr-form-msg sr-form-ok" role="status">
          Senha salva. Da próxima vez, entre com o seu e-mail e essa senha.
        </p>
      )}
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Painel</p>
          <h1>{o.org.nome}</h1>
          <p className="sr-muted">
            {muns.length === 1 ? "1 município" : `${num(muns.length)} municípios`} · {o.membros}{" "}
            {o.membros === 1 ? "pessoa na equipe" : "pessoas na equipe"}
          </p>
        </div>
        {muns.length > 0 && (
          <Link href={`/painel/sala?m=${muns[0].slug}`} className="sr-button">
            Abrir a sala de situação
          </Link>
        )}
      </header>

      {muns.length === 0 ? (
        <p className="sr-empty">Nenhum município ligado a este cliente ainda. Fale com o suporte do Saracura.</p>
      ) : (
        <>
          <section className="sr-kpis" aria-label="Resumo">
            <Kpi
              label="Municípios em atenção ou acima"
              value={num(emNivel.length)}
              note={`de ${num(muns.length)} acompanhados`}
            />
            <Kpi label="Setores em atenção ou acima" value={num(setoresEmNivel)} note={`${compact(pessoasEmNivel)} pessoas`} />
            <Kpi
              label="Pessoas em setores de risco"
              value={compact(pessoas)}
              note={`${num(muns.reduce((s, m) => s + m.setores, 0))} setores mapeados`}
            />
            <Kpi
              label="Municípios sob aviso do INMET"
              value={num(avisos)}
              note={avisos ? "veja os avisos na página de cada um" : "nenhum aviso agora"}
            />
          </section>

          <section className="sr-card" aria-labelledby="municipios">
            <h2 id="municipios">Seus municípios</h2>
            <p className="sr-muted sr-small">
              Do mais grave para o menos grave. O nível usa a referência nacional; com os alertas por setor, ele vai
              seguir os limiares que a sua equipe definir.
            </p>
            <div className="sr-table-wrap">
              <table className="sr-table">
                <thead>
                  <tr>
                    <th>Município</th>
                    <th>Nível</th>
                    <th className="sr-num">Setores em atenção</th>
                    <th className="sr-num">Pessoas nesses setores</th>
                    <th className="sr-num">Chuva 24 h</th>
                    <th className="sr-num">Chuva 72 h</th>
                    <th>
                      <span className="sr-visually-hidden">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {muns.map((m) => (
                    <tr key={m.ibge}>
                      <td>
                        <Link href={`/${m.slug}`}>{m.nome}</Link> <span className="sr-muted">{m.uf}</span>
                      </td>
                      <td>
                        <LevelBadge level={m.nivel} />
                      </td>
                      <td className="sr-num">
                        {num(m.setores_em_nivel)} <span className="sr-muted">de {num(m.setores)}</span>
                      </td>
                      <td className="sr-num">
                        {num(m.pessoas_em_nivel)}
                        {m.populacao && m.pessoas_em_nivel ? <span className="sr-muted"> · {pct(m.pessoas_em_nivel, m.populacao)}</span> : null}
                      </td>
                      <td className="sr-num">{m.estacoes ? mm(m.chuva_24h) : <span className="sr-muted">sem estação</span>}</td>
                      <td className="sr-num">{m.estacoes ? mm(m.chuva_72h) : <span className="sr-muted">—</span>}</td>
                      <td>
                        <Link href={`/painel/sala?m=${m.slug}`}>Sala de situação</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {emNivel.length > 0 && <p className="sr-small sr-muted">{LEVEL_HINT[emNivel[0].nivel]}</p>}
          </section>
        </>
      )}

      <section className="sr-card sr-roadmap" aria-labelledby="proximos">
        <h2 id="proximos">O que vem a seguir no seu painel</h2>
        <ol>
          <li>
            <strong>Alertas por setor.</strong> Sua equipe ajusta os limiares de chuva e recebe aviso no painel e por
            e-mail quando um setor muda de nível.
          </li>
          <li>
            <strong>Ocorrências e plano de contingência.</strong> A ocorrência abre sozinha, com linha do tempo e o
            checklist de cada nível.
          </li>
          <li>
            <strong>Relatório pós-evento.</strong> PDF pronto e pacote para o pedido de reconhecimento no S2iD.
          </li>
        </ol>
      </section>
    </>
  );
}
