import { LEVEL_HINT, LEVEL_META } from "@saracura/core";
import Link from "next/link";
import { Suspense } from "react";
import { DataTable } from "@/components/data-table";
import { EnsoSeasonCard } from "@/components/enso-season-card";
import { resumoPrevisao } from "@/components/forecast-strip";
import { Kpi } from "@/components/kpi";
import { LevelBadge } from "@/components/level-badge";
import { NavIcon } from "@/components/painel-nav";
import { RainSpark } from "@/components/rain-chart";
import { getForecast, getRainHistory } from "@/lib/data";
import { compact, dateTime, mm, num, pct } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/incidents";
import { FILTRO_NIVEL, NIVEL_ORDEM, celulas } from "@/lib/table";
import { painelContext, rpc } from "@/lib/painel";
import type { AparelhoPush, InscritosMunicipio, OrgEvent, OrgOverview } from "@/lib/types";

export default function PainelPage(props: PageProps<"/painel">) {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando o painel…</p>}>
      <Inicio searchParams={props.searchParams} />
    </Suspense>
  );
}

function eventHref(e: OrgEvent) {
  if (e.incident_id) return `/painel/ocorrencias/${e.incident_id}`;
  return e.slug ? `/painel/sala?m=${e.slug}` : null;
}

async function Inicio({ searchParams }: Pick<PageProps<"/painel">, "searchParams">) {
  const { senha } = await searchParams;
  const { db, org } = await painelContext();

  if (!org) {
    return (
      <div className="sr-empty" role="status">
        <p>
          <strong>Sua conta ainda não está ligada a nenhum cliente.</strong> Peça ao administrador da sua equipe um
          convite. Para contratar o Saracura para a sua prefeitura ou empresa, escreva para{" "}
          <a href="mailto:contato@saracura.app.br">contato@saracura.app.br</a> ou veja{" "}
          <Link href="/para-prefeituras">Para prefeituras</Link> e <Link href="/para-empresas">Para empresas</Link>.
        </p>
      </div>
    );
  }

  const [o, inscritos, aparelhos] = await Promise.all([
    rpc<OrgOverview>(db, "org_overview", { p_org: org.id }),
    // notificações no aparelho (migration 39); antes dela as duas voltam nulas e o painel segue sem elas
    rpc<InscritosMunicipio[]>(db, "org_push_inscritos", { p_org: org.id }),
    rpc<AparelhoPush[]>(db, "push_equipe_minhas", { p_org: org.id }),
  ]);
  if (!o) {
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar o painel agora. Recarregue a página em alguns segundos.
      </p>
    );
  }
  const muns = o.municipios;
  // chuva hora a hora das últimas 24 h de cada município, para a linha da tabela (até 12 municípios)
  const series = await Promise.all(muns.slice(0, 12).map((m) => getRainHistory({ ibge: m.ibge }, 1)));
  const serie = new Map(muns.slice(0, 12).map((m, i) => [m.ibge, series[i]?.pontos ?? null]));
  // Com a série carregada e nenhuma hora medida, o "0 mm" do resumo é falta de dado, não chuva zero.
  const semLeitura = (ibge: string) => {
    const p = serie.get(ibge);
    return p != null && p.every((x) => x.mm == null);
  };
  const ocorrencias = o.ocorrencias ?? [];
  const eventos = o.eventos ?? [];
  const emNivel = muns.filter((m) => m.nivel !== "normal");
  const pessoasEmNivel = muns.reduce((s, m) => s + m.pessoas_em_nivel, 0);
  const setoresEmNivel = muns.reduce((s, m) => s + m.setores_em_nivel, 0);
  const pessoas = muns.reduce((s, m) => s + m.pessoas, 0);
  const pior = emNivel[0];
  const foco = pior ?? muns[0];
  const previsao = foco ? resumoPrevisao(await getForecast(foco.ibge)) : null;
  // maior chuva medida em 24 h entre os municípios com leitura
  const maisChuva = muns
    .filter((m) => m.estacoes && !semLeitura(m.ibge) && m.chuva_24h != null)
    .toSorted((a, b) => (b.chuva_24h ?? 0) - (a.chuva_24h ?? 0))[0];
  const passos = [
    {
      feito: Boolean(o.alertas_personalizados),
      href: "/painel/alertas",
      texto: "Conferir os limiares de chuva de cada nível",
    },
    {
      feito: (o.contatos ?? 0) > 0,
      href: "/painel/contatos",
      texto: "Cadastrar quem recebe os avisos por e-mail",
    },
    {
      feito: (o.plano ?? 0) > 0,
      href: "/painel/plano",
      texto: "Escrever o plano de contingência de cada nível",
    },
    ...(aparelhos
      ? [
          {
            feito: aparelhos.length > 0,
            href: "/painel/notificacoes",
            texto: "Ativar os avisos no seu celular ou computador",
          },
        ]
      : []),
    {
      feito: o.membros > 1,
      href: "/painel/equipe",
      texto: "Convidar a equipe",
    },
  ];
  const faltam = passos.filter((p) => !p.feito).length;

  return (
    <>
      {senha === "ok" && (
        <p className="sr-form-msg sr-form-ok" role="status">
          Senha salva. Da próxima vez, entre com o seu e-mail e essa senha.
        </p>
      )}
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Início</p>
          <h1>{o.org.nome}</h1>
          <p className="sr-muted">
            {muns.length === 1 ? "1 município acompanhado" : `${num(muns.length)} municípios acompanhados`} · atualizado{" "}
            {dateTime(o.gerado_em)}
          </p>
        </div>
        {muns.length > 0 && (
          <Link href={`/painel/sala?m=${(pior ?? muns[0]).slug}`} className="sr-button">
            Abrir a sala de situação
          </Link>
        )}
      </header>

      {foco && (
        <section className={`sr-now is-${pior?.nivel ?? "normal"}`} aria-labelledby="situacao">
          <div className="sr-now-main">
            <p className="sr-now-label">Situação agora</p>
            <h2 id="situacao" className="sr-now-title">
              <LevelBadge level={pior?.nivel ?? "normal"} />
              {pior
                ? emNivel.length === 1
                  ? `${pior.nome} em ${LEVEL_META[pior.nivel].label.toLowerCase()}`
                  : `${num(emNivel.length)} municípios em atenção ou acima`
                : muns.length === 1
                  ? `${foco.nome} em nível normal`
                  : "Todos os municípios em nível normal"}
            </h2>
            <p className="sr-small">{LEVEL_HINT[pior?.nivel ?? "normal"]}</p>
          </div>
          <dl className="sr-now-facts">
            <div>
              <dt>Maior chuva em 24 h</dt>
              <dd>
                {maisChuva ? (
                  <>
                    {mm(maisChuva.chuva_24h)}
                    {muns.length > 1 && <span className="sr-muted sr-small"> · {maisChuva.nome}</span>}
                  </>
                ) : (
                  <span className="sr-muted">sem leitura</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Pessoas em setores em atenção</dt>
              <dd>{num(pessoasEmNivel)}</dd>
            </div>
            <div>
              <dt>Previsão</dt>
              <dd className="sr-now-forecast">{previsao ?? <span className="sr-muted">sem previsão</span>}</dd>
            </div>
          </dl>
        </section>
      )}

      {muns.length > 0 && (
        <nav className="sr-quick" aria-label="Atalhos">
          <Link href={`/painel/sala?m=${foco.slug}`}>
            <NavIcon name="sala" />
            <span>
              <strong>Sala de situação</strong>
              <span className="sr-small sr-muted">Mapa dos setores, chuva e rios agora</span>
            </span>
          </Link>
          <Link href="/painel/ocorrencias">
            <NavIcon name="ocorrencias" />
            <span>
              <strong>Ocorrências</strong>
              <span className="sr-small sr-muted">
                {ocorrencias.length
                  ? `${num(ocorrencias.length)} em andamento`
                  : "Abrir e acompanhar o atendimento"}
              </span>
            </span>
          </Link>
          <Link href="/painel/plano">
            <NavIcon name="plano" />
            <span>
              <strong>Plano de contingência</strong>
              <span className="sr-small sr-muted">O que fazer em cada nível</span>
            </span>
          </Link>
          <Link href="/painel/locais">
            <NavIcon name="locais" />
            <span>
              <strong>Locais e abrigos</strong>
              <span className="sr-small sr-muted">Abrigos e locais da equipe</span>
            </span>
          </Link>
          <Link href={`/painel/campanha?m=${foco.slug}`}>
            <NavIcon name="campanha" />
            <span>
              <strong>Gerar material de campanha</strong>
              <span className="sr-small sr-muted">Cartaz do Kit 72 horas com QR code</span>
            </span>
          </Link>
        </nav>
      )}

      {ocorrencias.length > 0 && (
        <section aria-labelledby="em-andamento" className="sr-block">
          <h2 id="em-andamento" className="sr-visually-hidden">
            Ocorrências em andamento
          </h2>
          <ul className="sr-incident-list">
            {ocorrencias.map((i) => (
              <li key={i.id} className={`sr-incident sr-incident-${i.nivel}`}>
                <Link href={`/painel/ocorrencias/${i.id}`} className="sr-incident-link">
                  <span className="sr-incident-title">{i.titulo}</span>
                  <span className="sr-incident-meta">
                    <LevelBadge level={i.nivel} />
                    <span className="sr-small sr-muted">
                      {STATUS_LABEL[i.status]} · {i.municipio} · desde {dateTime(i.aberta_em)}
                    </span>
                  </span>
                  <span className="sr-small">
                    {i.pendentes ? `${i.pendentes} ações do plano pendentes →` : "Abrir a ocorrência →"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {muns.length === 0 ? (
        <p className="sr-empty">Nenhum município ligado a este cliente ainda. Fale com o suporte do Saracura.</p>
      ) : (
        <>
          <section className="sr-kpis" aria-label="Resumo">
            <Kpi label="Municípios em atenção ou acima" value={num(emNivel.length)} note={`de ${num(muns.length)}`} />
            <Kpi
              label="Setores em atenção ou acima"
              value={num(setoresEmNivel)}
              note={`${compact(pessoasEmNivel)} pessoas`}
            />
            <Kpi
              label="Ocorrências em andamento"
              value={num(ocorrencias.length)}
              note={ocorrencias.length ? "veja acima" : "nenhuma agora"}
            />
            <Kpi
              label="Pessoas em setores de risco"
              value={compact(pessoas)}
              note={`${num(muns.reduce((s, m) => s + m.setores, 0))} setores mapeados`}
            />
            {inscritos && (
              <Link href="/painel/notificacoes" className="sr-kpi-link">
                <Kpi
                  label="Moradores com alertas no celular"
                  value={num(inscritos.reduce((s, m) => s + m.inscritos, 0))}
                  note="aparelhos inscritos na página pública"
                />
              </Link>
            )}
          </section>

          <div className="sr-painel-cols">
            <section className="sr-card" aria-labelledby="municipios">
              <h2 id="municipios">Seus municípios</h2>
              <DataTable
                rotulo="Seus municípios"
                busca={muns.length > 6 ? "Buscar município" : undefined}
                filtros={muns.length > 6 ? [FILTRO_NIVEL] : []}
                colunas={[
                  { label: "Município" },
                  { label: "Nível", desc: true },
                  { label: "Setores em atenção", num: true },
                  { label: "Pessoas", num: true },
                  { label: "Chuva 24 h", num: true },
                ]}
                linhas={muns.map((m) => ({
                  id: m.ibge,
                  texto: `${m.nome} ${m.uf}`,
                  tags: { nivel: m.nivel },
                  sort: [
                    m.nome,
                    NIVEL_ORDEM[m.nivel],
                    m.setores_em_nivel,
                    m.pessoas_em_nivel,
                    m.estacoes && !semLeitura(m.ibge) ? m.chuva_24h : null,
                  ],
                  cells: celulas(
                    <>
                      <Link href={`/painel/sala?m=${m.slug}`}>{m.nome}</Link> <span className="sr-muted">{m.uf}</span>
                    </>,
                    <LevelBadge key="l" level={m.nivel} />,
                    <>
                      {num(m.setores_em_nivel)} <span className="sr-muted">de {num(m.setores)}</span>
                    </>,
                    <>
                      {num(m.pessoas_em_nivel)}
                      {m.populacao && m.pessoas_em_nivel ? (
                        <span className="sr-muted"> · {pct(m.pessoas_em_nivel, m.populacao)}</span>
                      ) : null}
                    </>,
                    !m.estacoes ? (
                      <span className="sr-muted">sem estação</span>
                    ) : semLeitura(m.ibge) ? (
                      // estação sem nenhuma leitura em 24 h: não é "0 mm"
                      <span className="sr-muted">sem leitura em 24 h</span>
                    ) : (
                      <>
                        {mm(m.chuva_24h)}
                        {serie.get(m.ibge) && (
                          <RainSpark pontos={serie.get(m.ibge)!} label={`Chuva por hora nas últimas 24 h em ${m.nome}`} />
                        )}
                      </>
                    ),
                  ),
                }))}
              />
              {pior && <p className="sr-small sr-muted">{LEVEL_HINT[pior.nivel]}</p>}
            </section>

            <section className="sr-card" aria-labelledby="acontecimentos">
              <h2 id="acontecimentos">Últimos acontecimentos</h2>
              {eventos.length === 0 ? (
                <p className="sr-muted sr-small">
                  Nada nos últimos 7 dias. Quando um município mudar de nível ou uma ocorrência abrir, aparece aqui.
                </p>
              ) : (
                <ul className="sr-feed">
                  {eventos.map((e) => {
                    const href = eventHref(e);
                    return (
                      <li key={e.id}>
                        <div className="sr-feed-head">
                          <LevelBadge level={e.nivel} />
                          <time className="sr-small sr-muted" dateTime={e.em}>
                            {dateTime(e.em)}
                          </time>
                        </div>
                        <p className="sr-feed-title">{href ? <Link href={href}>{e.titulo}</Link> : e.titulo}</p>
                        {e.resumo && <p className="sr-feed-resumo">{e.resumo}</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <EnsoSeasonCard ibge={foco.ibge} nome={foco.nome} uf={foco.uf} slug={foco.slug} />
        </>
      )}

      {faltam > 0 && (
        <section className="sr-card sr-steps" aria-labelledby="passos">
          <h2 id="passos">Deixe o painel pronto para a próxima chuva</h2>
          <p className="sr-small sr-muted">
            {passos.length - faltam} de {passos.length} feitos. Leva poucos minutos e não precisa ser feito de uma vez.
          </p>
          <div className="sr-progress" aria-hidden="true">
            <span style={{ width: `${(100 * (passos.length - faltam)) / passos.length}%` }} />
          </div>
          <ol>
            {passos.map((p) => (
              <li key={p.href} className={p.feito ? "is-done" : undefined}>
                <span aria-hidden="true">{p.feito ? "✓" : "○"}</span>
                {p.feito ? <s>{p.texto}</s> : <Link href={p.href}>{p.texto}</Link>}
                {p.feito && <span className="sr-visually-hidden"> (feito)</span>}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
