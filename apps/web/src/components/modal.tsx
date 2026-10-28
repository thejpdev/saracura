"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Janela modal do painel, sobre o `<dialog>` nativo: prende o foco, fecha com Esc e escurece o fundo.
 * Clicar fora da caixa também fecha.
 */
export function Modal({
  aberto,
  aoFechar,
  titulo,
  children,
  acoes,
}: {
  aberto: boolean;
  aoFechar: () => void;
  titulo: string;
  children?: ReactNode;
  /** Botões no rodapé. */
  acoes: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (aberto && !d.open) d.showModal();
    if (!aberto && d.open) d.close();
  }, [aberto]);
  return (
    <dialog
      ref={ref}
      className="sr-modal"
      aria-labelledby={`${id}-t`}
      // Esc fecha o <dialog> sozinho; quando fomos nós que fechamos (aberto já é falso), não avisa de novo
      onClose={() => aberto && aoFechar()}
      onClick={(e) => {
        if (e.target === e.currentTarget) aoFechar();
      }}
    >
      <div className="sr-modal-box">
        <h2 id={`${id}-t`} className="sr-modal-title">
          {titulo}
        </h2>
        {children && <div className="sr-modal-body">{children}</div>}
        <div className="sr-modal-actions">{acoes}</div>
      </div>
    </dialog>
  );
}

export type Confirmacao = {
  titulo: string;
  mensagem?: ReactNode;
  /** Texto do botão que confirma, com o verbo da ação ("Sair", "Apagar"). */
  botao: string;
  /** Ação que tira acesso ou apaga algo: botão de confirmar em vermelho. */
  perigo?: boolean;
};

/** Pergunta "tem certeza?" antes de uma ação. O foco começa em "Cancelar", para Enter não confirmar sem querer. */
export function ConfirmDialog({
  aberto,
  aoCancelar,
  aoConfirmar,
  titulo,
  mensagem,
  botao,
  perigo,
}: Confirmacao & { aberto: boolean; aoCancelar: () => void; aoConfirmar: () => void }) {
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoCancelar}
      titulo={titulo}
      acoes={
        <>
          <button type="button" className="sr-button sr-button-ghost" onClick={aoCancelar} autoFocus>
            Cancelar
          </button>
          <button type="button" className={`sr-button${perigo ? " sr-button-danger" : ""}`} onClick={aoConfirmar}>
            {botao}
          </button>
        </>
      }
    >
      {typeof mensagem === "string" ? <p>{mensagem}</p> : mensagem}
    </Modal>
  );
}

/**
 * Botão de envio que pede confirmação num modal antes de enviar o formulário em que está. Serve em formulários
 * renderizados no servidor (sair da conta, apagar um local).
 */
export function ConfirmButton({
  children,
  className,
  disabled,
  confirma,
  name,
  value,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  confirma: Confirmacao;
  /** Como num botão de envio: vai junto com o formulário (ex.: acao=referencia). */
  name?: string;
  value?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setAberto(true)}>
        {children}
      </button>
      {/* Quem envia de fato, depois do "sim": leva name/value como o botão original levaria */}
      <button ref={ref} type="submit" name={name} value={value} hidden tabIndex={-1} aria-hidden="true" />
      <ConfirmDialog
        {...confirma}
        aberto={aberto}
        aoCancelar={() => setAberto(false)}
        aoConfirmar={() => {
          setAberto(false);
          ref.current?.form?.requestSubmit(ref.current);
        }}
      />
    </>
  );
}
