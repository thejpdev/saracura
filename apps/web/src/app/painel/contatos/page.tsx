import { ConfirmButton } from "@/components/modal";
import { LEVEL_META } from "@saracura/core";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { LevelBadge } from "@/components/level-badge";
import { dateTime } from "@/lib/format";
import { painelContext, rpc } from "@/lib/painel";
import type { OrgContacts, ThresholdLevel } from "@/lib/types";
import { removerContato, salvarContato } from "../actions";

export const metadata: Metadata = { title: "Quem recebe os avisos" };

const NIVEIS: ThresholdLevel[] = ["atencao", "alerta", "alerta_maximo"];
const STATUS = {
  pendente: "Na fila",
  enviado: "Enviado",
  falhou: "Não enviado",
} as const;

export default function ContatosPage() {
  return (
    <Suspense fallback={<p className="sr-muted">Carregando os contatos…</p>}>
      <Contatos />
    </Suspense>
  );
}

function iniciais(nome: string): string {
  const p = nome.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}

function NiveisFields({ marcados }: { marcados: ThresholdLevel[] }) {
  return (
    <fieldset className="sr-plain">
      <legend className="sr-small">Avisar a partir de qual nível</legend>
      <div className="sr-check-row">
        {NIVEIS.map((n) => (
          <label key={n} className="sr-check">
            <input type="checkbox" name="niveis" value={n} defaultChecked={marcados.includes(n)} />
            <span>{LEVEL_META[n].label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

async function Contatos() {
  const { db, org } = await painelContext("/painel/contatos");
  if (!org) return <p className="sr-empty">Sua conta ainda não está ligada a nenhum cliente.</p>;
  const c = await rpc<OrgContacts>(db, "org_contacts", { p_org: org.id });
  if (!c)
    return (
      <p className="sr-empty" role="alert">
        Não foi possível carregar os contatos agora.
      </p>
    );
  const emailPronto = Boolean(process.env.RESEND_API_KEY);

  return (
    <>
      <header className="sr-painel-head">
        <div>
          <p className="sr-eyebrow">Avisos por e-mail</p>
          <h1>Quem recebe os avisos</h1>
          <p className="sr-muted">
            Quando um município sobe de nível, cada pessoa daqui recebe um e-mail, se escolheu aquele nível. O mesmo
            nível não se repete em 30 minutos (alerta máximo sempre vai). Quem estava em alerta recebe também a volta ao
            normal.
          </p>
        </div>
      </header>

      {!emailPronto && (
        <p className="sr-note" role="status">
          O envio de e-mail ainda não está configurado neste servidor (falta a chave do Resend). Os avisos aparecem no
          painel, mas os e-mails ficam marcados como não enviados.
        </p>
      )}

      {c.pode_editar && (
        <details className="sr-add" open={c.contatos.length === 0 || undefined}>
          <summary className="sr-button">＋ Adicionar pessoa</summary>
          <div className="sr-add-panel">
            <h2>Nova pessoa</h2>
            {c.equipe_sem_contato.length > 0 && (
              <p className="sr-small sr-muted">Da sua equipe, ainda não recebem: {c.equipe_sem_contato.join(", ")}.</p>
            )}
            <ActionForm action={salvarContato} submit="Adicionar" className="sr-form sr-form-grid">
              <input type="hidden" name="org" value={org.id} />
              <label>
                Nome
                <input name="nome" required placeholder="Ex.: Coordenação de plantão" />
              </label>
              <label>
                E-mail
                <input name="email" type="email" required placeholder="nome@prefeitura.gov.br" list="equipe-emails" />
                <datalist id="equipe-emails">
                  {c.equipe_sem_contato.map((e) => (
                    <option key={e} value={e} />
                  ))}
                </datalist>
              </label>
              <label>
                <span>
                  Função <span className="sr-muted">(opcional)</span>
                </span>
                <input name="papel" placeholder="Ex.: Coordenador da Defesa Civil" />
              </label>
              <NiveisFields marcados={["alerta", "alerta_maximo"]} />
            </ActionForm>
          </div>
        </details>
      )}

      <section className="sr-card sr-list-card" aria-labelledby="lista">
        <div className="sr-list-head">
          <h2 id="lista">
            Recebem os avisos <span className="sr-count">{c.contatos.length}</span>
          </h2>
        </div>
        {c.contatos.length === 0 ? (
          <p className="sr-list-empty">
            Ninguém ainda: sem contatos, ninguém recebe e-mail. Comece pela coordenação e por quem fica de plantão.
          </p>
        ) : (
          <ul className="sr-rows">
            {c.contatos.map((p) => {
              const linha = (
                <>
                  <span className="sr-avatar" aria-hidden="true">
                    {iniciais(p.nome)}
                  </span>
                  <span className="sr-row-main">
                    <span className="sr-row-title">
                      {p.nome}
                      {p.papel && <span className="sr-muted"> · {p.papel}</span>}
                    </span>
                    <span className="sr-row-sub">{p.email}</span>
                  </span>
                  <span className="sr-row-meta" aria-label="Recebe a partir de">
                    {NIVEIS.filter((n) => p.niveis.includes(n)).map((n) => (
                      <LevelBadge key={n} level={n} />
                    ))}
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
                        <ActionForm action={salvarContato} submit="Salvar alterações" className="sr-form sr-form-grid">
                          <input type="hidden" name="org" value={org.id} />
                          <input type="hidden" name="id" value={p.id} />
                          <label>
                            Nome
                            <input name="nome" required defaultValue={p.nome} />
                          </label>
                          <label>
                            E-mail
                            <input name="email" type="email" required defaultValue={p.email ?? ""} />
                          </label>
                          <label>
                            <span>
                              Função <span className="sr-muted">(opcional)</span>
                            </span>
                            <input name="papel" defaultValue={p.papel ?? ""} />
                          </label>
                          <NiveisFields marcados={p.niveis} />
                        </ActionForm>
                        <form action={removerContato} className="sr-row-danger">
                          <input type="hidden" name="org" value={org.id} />
                          <input type="hidden" name="id" value={p.id} />
                          <ConfirmButton
                            className="sr-link-button sr-small sr-danger"
                            confirma={{
                              titulo: `Parar de enviar para ${p.nome}?`,
                              mensagem: "Essa pessoa deixa de receber os avisos de nível. Para voltar, é preciso cadastrar de novo.",
                              botao: "Parar de enviar",
                              perigo: true,
                            }}
                          >
                            Parar de enviar para {p.nome}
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

      <section className="sr-card" aria-labelledby="enviados">
        <h2 id="enviados">Últimos e-mails</h2>
        {c.enviados.length === 0 ? (
          <p className="sr-muted">
            Nenhum e-mail ainda. Eles aparecem aqui quando um município muda de nível. Os limiares ficam em{" "}
            <Link href="/painel/alertas">Alertas</Link>.
          </p>
        ) : (
          <div className="sr-table-wrap">
            <table className="sr-table">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Para</th>
                  <th>Assunto</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {c.enviados.map((e) => (
                  <tr key={e.id}>
                    <td>{dateTime(e.criado_em)}</td>
                    <td className="sr-break">{e.destino}</td>
                    <td>{e.assunto}</td>
                    <td>
                      <span className={`sr-send sr-send-${e.status}`}>{STATUS[e.status]}</span>
                      {e.erro && <span className="sr-small sr-muted"> · {e.erro}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
