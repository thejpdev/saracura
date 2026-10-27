import { LEVEL_META } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { LevelBadge } from "@/components/level-badge";
import { num } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import type { AlertSettings, Threshold, ThresholdLevel } from "@/lib/types";
import { salvarAlertas } from "../actions";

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
  const s = await rpc<AlertSettings>(db, "org_alert_settings", {
    p_org: org.id,
  });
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

  const tabela = (perfil: Threshold["perfil"], titulo: string, qtd: number, nota: string) => (
    <fieldset className="sr-thresholds">
      <legend>
        {titulo}{" "}
        <span className="sr-muted sr-small">
          · {num(qtd)} {qtd === 1 ? "setor" : "setores"}
        </span>
      </legend>
      <p className="sr-small sr-muted">{nota}</p>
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
        secondary={s.personalizado ? { label: "Voltar à referência nacional", value: "referencia" } : undefined}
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
          {tabela(
            "muito_alto",
            "Setores de risco muito alto",
            s.setores.muito_alto,
            "Onde o solo cede com menos chuva. Muitas Defesas Civis usam valores menores aqui.",
          )}
          {tabela(
            "padrao",
            "Demais setores",
            s.setores.padrao,
            "Setores de risco alto, médio ou baixo e áreas próprias.",
          )}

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
    </>
  );
}
