"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/modal";
import { IconeCompartilhar } from "@/components/pwa";
import { toast } from "@/components/toast";
import {
  PushErro,
  assinaturaAtual,
  guardarSeguidos,
  inscreverAparelho,
  iosPrecisaInstalar,
  municipiosSeguidos,
  suportaPush,
} from "@/lib/push-client";

type Estado = "inicial" | "ativo" | "inativo";
type Janela = null | "ativar" | "cancelar" | "instalar" | "sem-suporte";

/**
 * "Receber alertas" da página pública do município: notificação no aparelho quando o município entra em alerta
 * ou alerta máximo. Sem conta e sem dado pessoal; o estado fica no próprio navegador, então a página continua a
 * mesma (em cache) para todo mundo e nada vai ao banco só por abrir a página.
 */
export function ReceberAlertas({ ibge, nome }: { ibge: string; nome: string }) {
  const [estado, setEstado] = useState<Estado>("inicial");
  const [janela, setJanela] = useState<Janela>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const segue = municipiosSeguidos().includes(ibge);
      // seguia, mas a inscrição do navegador sumiu (permissão retirada, dados apagados): mostra como inativo
      const sub = segue ? await assinaturaAtual().catch(() => null) : null;
      if (vivo) setEstado(segue && sub && Notification.permission === "granted" ? "ativo" : "inativo");
    })();
    return () => {
      vivo = false;
    };
  }, [ibge]);

  const abrir = () => {
    if (estado === "ativo") return setJanela("cancelar");
    if (iosPrecisaInstalar()) return setJanela("instalar");
    if (!suportaPush()) return setJanela("sem-suporte");
    setJanela("ativar");
  };

  const ativar = async () => {
    setOcupado(true);
    try {
      const inscricao = await inscreverAparelho();
      const r = await fetch("/api/alertas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...inscricao, ibge }),
      });
      const j = (await r.json().catch(() => ({}))) as { erro?: string };
      if (!r.ok) throw new PushErro(j.erro ?? "Não foi possível ativar agora. Tente de novo em alguns segundos.");
      guardarSeguidos([...municipiosSeguidos(), ibge]);
      setEstado("ativo");
      setJanela(null);
      toast("ok", `Pronto. Você recebe um aviso quando ${nome} entrar em alerta.`);
    } catch (e) {
      toast("erro", e instanceof PushErro ? e.message : "Não foi possível ativar agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  };

  const cancelar = async () => {
    setOcupado(true);
    try {
      const sub = await assinaturaAtual();
      if (sub) {
        const r = await fetch("/api/alertas", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint, ibge }),
        });
        if (!r.ok) throw new Error();
      }
      guardarSeguidos(municipiosSeguidos().filter((x) => x !== ibge));
      setEstado("inativo");
      setJanela(null);
      toast("ok", `Você não recebe mais alertas de ${nome}.`);
    } catch {
      toast("erro", "Não foi possível cancelar agora. Tente de novo em alguns segundos.");
    } finally {
      setOcupado(false);
    }
  };

  const fechar = () => !ocupado && setJanela(null);
  const ativo = estado === "ativo";

  return (
    <>
      <button
        type="button"
        className={`sr-button sr-alertas-botao${ativo ? " sr-button-ghost is-ativo" : ""}`}
        onClick={abrir}
        aria-pressed={ativo}
      >
        <IconeSino ativo={ativo} />
        {ativo ? "Recebendo alertas" : "Receber alertas"}
      </button>

      <Modal
        aberto={janela === "ativar"}
        aoFechar={fechar}
        titulo={`Alertas de ${nome} neste aparelho`}
        acoes={
          <>
            <button type="button" className="sr-button sr-button-ghost" onClick={fechar} disabled={ocupado}>
              Agora não
            </button>
            <button type="button" className="sr-button" onClick={ativar} disabled={ocupado} autoFocus>
              {ocupado ? "Ativando…" : "Ativar alertas"}
            </button>
          </>
        }
      >
        <ul className="sr-alertas-lista">
          <li>Avisamos quando {nome} entrar em <strong>alerta</strong> ou <strong>alerta máximo</strong>.</li>
          <li>No máximo um aviso por nível a cada 6 horas. Nada de propaganda.</li>
          <li>Sem cadastro: não pedimos nome, e-mail nem telefone.</li>
          <li>Para parar, é só tocar de novo neste botão.</li>
        </ul>
        <p className="sr-small sr-muted">
          O navegador vai pedir permissão para mostrar notificações. Informação de apoio: em emergência, siga a Defesa
          Civil (199).
        </p>
      </Modal>

      <Modal
        aberto={janela === "cancelar"}
        aoFechar={fechar}
        titulo={`Parar os alertas de ${nome}?`}
        acoes={
          <>
            <button type="button" className="sr-button sr-button-ghost" onClick={fechar} disabled={ocupado} autoFocus>
              Continuar recebendo
            </button>
            <button type="button" className="sr-button sr-button-danger" onClick={cancelar} disabled={ocupado}>
              {ocupado ? "Cancelando…" : "Parar alertas"}
            </button>
          </>
        }
      >
        <p>Este aparelho deixa de receber os avisos de {nome}. Os outros municípios que você segue continuam.</p>
      </Modal>

      <Modal
        aberto={janela === "instalar"}
        aoFechar={fechar}
        titulo="No iPhone, instale o Saracura primeiro"
        acoes={
          <button type="button" className="sr-button" onClick={fechar} autoFocus>
            Entendi
          </button>
        }
      >
        <ol className="sr-alertas-lista">
          <li>
            No Safari, toque em <IconeCompartilhar /> <strong>Compartilhar</strong>.
          </li>
          <li>
            Escolha <strong>Adicionar à Tela de Início</strong>.
          </li>
          <li>Abra o Saracura pelo ícone novo, volte a esta página e toque em Receber alertas.</li>
        </ol>
        <p className="sr-small sr-muted">A Apple só libera notificações de sites instalados na tela de início (iOS 16.4 ou mais novo).</p>
      </Modal>

      <Modal
        aberto={janela === "sem-suporte"}
        aoFechar={fechar}
        titulo="Este navegador não recebe notificações"
        acoes={
          <button type="button" className="sr-button" onClick={fechar} autoFocus>
            Entendi
          </button>
        }
      >
        <p>
          Abra esta página no Chrome, Edge, Firefox ou Safari atualizado para receber os alertas de {nome}. Em janela
          anônima as notificações também ficam desligadas.
        </p>
      </Modal>
    </>
  );
}

export function IconeSino({ ativo }: { ativo?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2zM10 20.5a2 2 0 0 0 4 0" />
      {ativo && <path d="M9.5 11.5l1.8 1.8 3.4-3.6" />}
    </svg>
  );
}
