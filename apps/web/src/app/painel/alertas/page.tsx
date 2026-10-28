import { LEVEL_META } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { LevelBadge } from "@/components/level-badge";
import { num } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import type { AlertSettings, OrgRiverStage, Threshold, ThresholdLevel } from "@/lib/types";
import { salvarAlertas, salvarCotas } from "../actions";

export const metadata: Metadata = { title: "Alertas" };

const NIVEIS: ThresholdLevel[] = ["atencao", "alerta", "alerta_maximo"];
const JANELAS = [
  { key: "chuva_1h", label: "1 hora" },
  { key: "chuva_24h", label: "24 horas" },
  { key: "chuva_72h", label: "72 horas" },
] as const;

export default function AlertasPage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando os alertas…</p>}>
      <Alertas />
    </Suspense>
  );
}

async function Alertas() {
  const { db, org } = await painelContext("/painel/alertas");
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;
  const [s, rios] = await Promise.all([
    rpc<AlertSettings>(db, "org_alert_settings", { p_org: org.id }),
    // antes da migration 19 a função não existe: a seção das cotas não aparece
    rpc<OrgRiverStage[]>(db, "org_river_stages", { p_org: org.id }),
  ]);
  if (!s)
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar os alertas agora.
      </p>
    );

  const agora = s.agora ?? {};
  const total = Object.values(agora).reduce((a, b) => a + (b ?? 0), 0);
  const ref = Object.fromEntries(s.referencia.map((r) => [r.nivel, r]));
  const lim = (perfil: Threshold["perfil"], nivel: ThresholdLevel) =>
    s.limiares.find((l) => l.perfil === perfil && l.nivel === nivel);

  const tabela = (perfil: Threshold["perfil"], titulo: string, qtd: number, nota: string, tag?: string) => (
    <fieldset className={`sr-thresholds is-${perfil}`}>
      <legend className="sr-visually-hidden">{titulo}</legend>
      <div className="sr-thresholds-head">
        <span className="sr-thresholds-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            {perfil === "muito_alto" ? (
              <path d="M3 20h18L14 5l-3.5 6L8 8 3 20zM11.5 14l1 1.5" />
            ) : (
              <path d="M3 20h18l-6-9-3 4-2-2-7 7z" />
            )}
          </svg>
        </span>
        <div>
          <p className="sr-thresholds-title">
            {titulo} {tag && <span className="sr-chip sr-chip-strong">{tag}</span>}
          </p>
          <p className="sr-small sr-muted">
            {num(qtd)} {qtd === 1 ? "setor" : "setores"} · {nota}
          </p>
        </div>
      </div>
      <div className="sr-table-wrap">
        <table className="sr-table sr-threshold-table">
          <thead>
            <tr>
              <th>Nível</th>
              {JANELAS.map((j) => (
                <th key={j.key} className="sr-num">
                  Chuva em {j.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {NIVEIS.map((n) => (
              <tr key={n}>
                <th scope="row">
                  <LevelBadge level={n} />
                </th>
                {JANELAS.map((j) => {
                  const v = lim(perfil, n)?.[j.key];
                  return (
                    <td key={j.key} className="sr-num" data-label={`${j.label} (mm)`}>
                      <label className="sr-mm">
                        <span className="sr-visually-hidden">
                          {LEVEL_META[n].label}, chuva em {j.label}
                        </span>
                        <input
                          name={`${perfil}.${n}.${j.key}`}
                          type="number"
                          inputMode="decimal"
                          min="1"
                          step="any"
                          defaultValue={v ?? ""}
                          placeholder={ref[n] ? String(ref[n][j.key]) : ""}
                        />
                        <span aria-hidden="true">mm</span>
                      </label>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </fieldset>
  );

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Alertas</p>
          <h1>Quando cada setor muda de nível</h1>
          <p className="sr-muted">
            O nível de um setor é o maior entre a chuva medida perto dele e o aviso oficial do INMET. Quando um
            município muda de nível, o Saracura avisa quem está em{" "}
            <Link href="/painel/contatos">Quem recebe os avisos</Link> e, se você quiser, abre uma ocorrência.
          </p>
        </div>
      </header>

      <section className="sr-card" aria-labelledby="agora">
        <h2 id="agora">Agora, com estes limiares</h2>
        {total === 0 ? (
          <p className="sr-muted">Os setores ainda não foram avaliados. Isso acontece a cada coleta de dados.</p>
        ) : (
          <ul className="sr-level-counts">
            {(["alerta_maximo", "alerta", "atencao", "normal"] as const).map((n) => (
              <li key={n}>
                <LevelBadge level={n} /> <strong>{num(agora[n] ?? 0)}</strong>{" "}
                <span className="sr-muted">{(agora[n] ?? 0) === 1 ? "setor" : "setores"}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="sr-small sr-muted">
          {s.personalizado
            ? "Sua equipe ajustou os limiares. Ao salvar, os setores são recalculados na hora."
            : "Valendo os limiares de referência nacional. Ajuste se a sua Defesa Civil usa outros valores."}
        </p>
      </section>

      <ActionForm
        action={salvarAlertas}
        submit="Salvar alertas"
        secondary={
          s.personalizado
            ? {
                label: "Voltar à referência nacional",
                value: "referencia",
                confirma: {
                  titulo: "Voltar à referência nacional?",
                  mensagem: "Os limiares que a sua equipe ajustou são descartados e os setores são recalculados na hora.",
                  botao: "Voltar à referência",
                },
              }
            : undefined
        }
        className="sr-form sr-card sr-alert-form"
        readOnly={!s.pode_editar}
      >
        <input type="hidden" name="org" value={org.id} />
        <fieldset disabled={!s.pode_editar} className="sr-plain">
          {!s.pode_editar && (
            <p className="sr-note">Só admin ou coordenação podem mudar os alertas. Você pode ver como estão.</p>
          )}
          <h2>Limiares de chuva</h2>
          <p className="sr-small sr-muted">
            Basta uma das janelas passar do valor para o setor entrar no nível. Deixe em branco para não usar aquela
            janela. Cada nível precisa de chuva maior ou igual à do nível de baixo.
          </p>
          <div className="sr-profiles">
            {tabela(
              "muito_alto",
              "Setores de risco muito alto",
              s.setores.muito_alto,
              "onde o solo cede com menos chuva. Muitas Defesas Civis usam valores menores aqui.",
              "mais sensíveis",
            )}
            {tabela(
              "padrao",
              "Demais setores",
              s.setores.padrao,
              "setores de risco alto, médio ou baixo e áreas próprias.",
            )}
          </div>

          <h2>Aviso oficial</h2>
          <label className="sr-check">
            <input type="checkbox" name="usar_aviso" defaultChecked={s.usar_aviso_oficial} />
            <span>
              Considerar os avisos do INMET
              <span className="sr-small sr-muted">
                {" "}
                · um setor dentro de um aviso de perigo fica pelo menos em alerta, mesmo sem chuva medida perto
              </span>
            </span>
          </label>

          <h2>Ocorrência automática</h2>
          <label className="sr-inline-field">
            Abrir uma ocorrência quando um município chegar a
            <select name="ocorrencia_auto" defaultValue={s.ocorrencia_auto ?? ""}>
              <option value="atencao">Atenção</option>
              <option value="alerta">Alerta (recomendado)</option>
              <option value="alerta_maximo">Alerta máximo</option>
              <option value="">Nunca: abro à mão</option>
            </select>
          </label>
          <p className="sr-small sr-muted">
            A ocorrência já vem com o checklist do <Link href="/painel/plano">plano de contingência</Link> daquele
            nível.
          </p>
        </fieldset>
      </ActionForm>

      {rios && rios.length > 0 && <CotasRios org={org.id} rios={rios} podeEditar={s.pode_editar} />}
    </>
  );
}

function CotasRios({ org, rios, podeEditar }: { org: string; rios: OrgRiverStage[]; podeEditar: boolean }) {
  return (
    <ActionForm
      action={salvarCotas}
      submit="Salvar cotas"
      className="sr-form sr-card sr-alert-form"
      readOnly={!podeEditar}
    >
      <input type="hidden" name="org" value={org} />
      <fieldset disabled={!podeEditar} className="sr-plain">
        <h2 id="cotas">Cotas dos rios</h2>
        <p className="sr-small sr-muted">
          Altura da água na régua de cada estação (em cm) em que o rio pede atenção, alerta ou alerta máximo. Cada rio
          tem a sua régua, por isso não há valor de referência: use as cotas que a Defesa Civil já conhece (por exemplo,
          a altura em que a água chega à primeira rua). Deixe em branco o que não usar. Quando o rio passa de uma cota,
          o painel registra e quem está em &quot;Quem recebe os avisos&quot; recebe um e-mail, com as mesmas regras do aviso
          por chuva. As cotas não mudam o nível dos setores.
        </p>
        <div className="sr-table-wrap">
          <table className="sr-table sr-threshold-table">
            <thead>
              <tr>
                <th>Estação</th>
                <th className="sr-num">Agora</th>
                <th className="sr-num">Máximo em 30 dias</th>
                {NIVEIS.map((n) => (
                  <th key={n} className="sr-num">
                    <LevelBadge level={n} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rios.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <input type="hidden" name="estacao" value={r.id} />
                    {r.nome ?? r.codigo}
                    <span className="sr-small sr-muted">
                      {" "}
                      · {r.municipio} ({r.uf}) · ANA {r.codigo}
                    </span>
                  </th>
                  <td className="sr-num" data-label="Agora">
                    {r.nivel_cm == null ? "—" : `${num(r.nivel_cm)} cm`}
                  </td>
                  <td className="sr-num" data-label="Máximo em 30 dias">
                    {r.max_30d == null ? "—" : `${num(r.max_30d)} cm`}
                  </td>
                  {NIVEIS.map((n) => (
                    <td key={n} className="sr-num" data-label={`${LEVEL_META[n].label} (cm)`}>
                      <label className="sr-mm">
                        <span className="sr-visually-hidden">
                          {LEVEL_META[n].label}, cota em {r.nome ?? r.codigo}
                        </span>
                        <input
                          name={`${r.id}.${n}`}
                          type="number"
                          inputMode="numeric"
                          min="1"
                          step="any"
                          defaultValue={r[n] ?? ""}
                        />
                        <span aria-hidden="true">cm</span>
                      </label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>
    </ActionForm>
  );
}
