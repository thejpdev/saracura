"use client";

import { useActionState, useRef, useState } from "react";
import { ConfirmButton, ConfirmDialog } from "@/components/modal";
import { convidar, mudarPapel, remover, type ActionState } from "@/app/painel/actions";
import { ROLE_HINT, ROLE_LABEL } from "@/lib/roles";
import type { MemberRole } from "@/lib/types";

const ROLES = Object.keys(ROLE_LABEL) as MemberRole[];

function Msg({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p className={`sr-form-msg ${state.erro ? "sr-form-erro" : "sr-form-ok"}`} role={state.erro ? "alert" : "status"}>
      {state.erro ?? state.aviso}
    </p>
  );
}

export function InviteForm({ orgId }: { orgId: string }) {
  const [state, action, pending] = useActionState(convidar, null);
  return (
    <form action={action} className="sr-form sr-invite">
      <input type="hidden" name="org" value={orgId} />
      <label>
        E-mail
        <input name="email" type="email" required placeholder="nome@prefeitura.gov.br" />
      </label>
      <label>
        Papel
        <select name="role" defaultValue="tecnico">
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}: {ROLE_HINT[r]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="sr-button" disabled={pending}>
        {pending ? "Enviando…" : "Enviar convite"}
      </button>
      <Msg state={state} />
    </form>
  );
}

export function MemberControls({
  orgId,
  userId,
  role,
  email,
  self,
}: {
  orgId: string;
  userId: string;
  role: MemberRole;
  email: string;
  self: boolean;
}) {
  const [roleState, roleAction, rolePending] = useActionState(mudarPapel, null);
  const [delState, delAction, delPending] = useActionState(remover, null);
  // Papel escolhido no seletor, esperando a confirmação no modal
  const [novo, setNovo] = useState<MemberRole | null>(null);
  const selRef = useRef<HTMLSelectElement>(null);
  return (
    <div className="sr-member-controls">
      {self ? (
        // O próprio papel não muda por aqui: evita se rebaixar sem querer e ficar sem acesso de volta
        <span className="sr-member-self" title="Só outro administrador pode mudar o seu papel">
          {ROLE_LABEL[role]}
        </span>
      ) : (
        <form action={roleAction}>
          <input type="hidden" name="org" value={orgId} />
          <input type="hidden" name="user" value={userId} />
          <label className="sr-visually-hidden" htmlFor={`role-${userId}`}>
            Papel de {email}
          </label>
          <select
            ref={selRef}
            id={`role-${userId}`}
            name="role"
            defaultValue={role}
            disabled={rolePending}
            onChange={(e) => setNovo(e.currentTarget.value as MemberRole)}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <ConfirmDialog
            aberto={novo != null}
            titulo="Mudar o papel?"
            mensagem={
              <p>
                <strong className="sr-break">{email}</strong> passa de {ROLE_LABEL[role]} para{" "}
                <strong>{novo && ROLE_LABEL[novo]}</strong>. {novo && ROLE_HINT[novo]}
              </p>
            }
            botao="Mudar o papel"
            aoCancelar={() => {
              if (selRef.current) selRef.current.value = role;
              setNovo(null);
            }}
            aoConfirmar={() => {
              setNovo(null);
              selRef.current?.form?.requestSubmit();
            }}
          />
        </form>
      )}
      <form action={delAction}>
        <input type="hidden" name="org" value={orgId} />
        <input type="hidden" name="user" value={userId} />
        <ConfirmButton
          className="sr-link-button sr-small sr-danger"
          disabled={delPending}
          confirma={
            self
              ? {
                  titulo: "Sair desta equipe?",
                  mensagem:
                    "Você perde o acesso ao painel deste cliente na hora e só volta se outro administrador te convidar de novo.",
                  botao: "Sair da equipe",
                  perigo: true,
                }
              : {
                  titulo: "Remover da equipe?",
                  mensagem: (
                    <p>
                      <strong className="sr-break">{email}</strong> perde o acesso ao painel na hora. Para voltar, é
                      preciso convidar de novo.
                    </p>
                  ),
                  botao: "Remover",
                  perigo: true,
                }
          }
        >
          {self ? "Sair da equipe" : "Remover"}
        </ConfirmButton>
      </form>
      <Msg state={delState ?? roleState} />
    </div>
  );
}
