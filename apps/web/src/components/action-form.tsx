"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionState } from "@/app/painel/actions";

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
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children: ReactNode;
  submit: string;
  pending?: string;
  /** Segundo botão (ex.: restaurar padrão): envia o mesmo formulário com acao=<value>. */
  secondary?: { label: string; value: string };
  className?: string;
  /** Sem permissão para salvar: mostra os campos sem os botões. */
  readOnly?: boolean;
  /** Botão principal em estilo secundário (para ações de apoio). */
  ghost?: boolean;
}) {
  const [state, run, pending] = useActionState(action, null);
  return (
    <form action={run} className={className}>
      {children}
      {!readOnly && (
        <div className="sr-form-actions">
          <button type="submit" className={ghost ? "sr-button sr-button-ghost" : "sr-button"} disabled={pending}>
            {pending ? pendingLabel : submit}
          </button>
          {secondary && (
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
