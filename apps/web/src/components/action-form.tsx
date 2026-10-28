"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionState } from "@/app/painel/actions";
import { ConfirmButton, type Confirmacao } from "@/components/modal";

/**
 * Formulário ligado a uma server action, com estado de envio e mensagem de retorno.
 * Os campos vêm como children (podem ser renderizados no servidor).
 */
export function ActionForm({
  action,
  children,
  submit,
  pending: pendingLabel = "Salvando…",
  secondary,
  className = "sr-form",
  readOnly = false,
  ghost = false,
  confirma,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: ReactNode;
  submit: string;
  pending?: string;
  /** Segundo botão (ex.: restaurar padrão): envia o mesmo formulário com acao=<value>. */
  secondary?: { label: string; value: string; confirma?: Confirmacao };
  className?: string;
  /** Sem permissão para salvar: mostra os campos sem os botões. */
  readOnly?: boolean;
  /** Botão principal em estilo secundário (para ações de apoio). */
  ghost?: boolean;
  /** Pede confirmação num modal antes de enviar (encerrar, apagar). */
  confirma?: Confirmacao;
}) {
  const [state, run, pending] = useActionState(action, null);
  return (
    <form action={run} className={className}>
      {children}
      {!readOnly && (
        <div className="sr-form-actions">
          {confirma ? (
            <ConfirmButton className={ghost ? "sr-button sr-button-ghost" : "sr-button"} disabled={pending} confirma={confirma}>
              {pending ? pendingLabel : submit}
            </ConfirmButton>
          ) : (
            <button type="submit" className={ghost ? "sr-button sr-button-ghost" : "sr-button"} disabled={pending}>
              {pending ? pendingLabel : submit}
            </button>
          )}
          {secondary?.confirma ? (
            <ConfirmButton
              className="sr-button sr-button-ghost"
              disabled={pending}
              confirma={secondary.confirma}
              name="acao"
              value={secondary.value}
            >
              {secondary.label}
            </ConfirmButton>
          ) : secondary && (
            <button
              type="submit"
              name="acao"
              value={secondary.value}
              className="sr-button sr-button-ghost"
              disabled={pending}
            >
              {secondary.label}
            </button>
          )}
        </div>
      )}
      {state && (
        <p
          className={`sr-form-msg ${state.erro ? "sr-form-erro" : "sr-form-ok"}`}
          role={state.erro ? "alert" : "status"}
        >
          {state.erro ?? state.aviso}
        </p>
      )}
    </form>
  );
}
