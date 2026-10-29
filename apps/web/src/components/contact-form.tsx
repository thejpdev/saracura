"use client";

import { useActionState, useState } from "react";
import { enviarContato } from "@/app/(site)/contato/actions";
import { ASSUNTO_LABEL, CONTATO_EMAIL, type Assunto } from "@/lib/contato";

const ORGANIZACAO: Record<Assunto, { label: string; placeholder: string }> = {
  prefeitura: { label: "Prefeitura ou órgão", placeholder: "Ex.: Defesa Civil de Petrópolis" },
  empresa: { label: "Empresa", placeholder: "Nome da empresa" },
  outro: { label: "Instituição (opcional)", placeholder: "Universidade, imprensa, ONG…" },
};

const MENSAGEM: Record<Assunto, string> = {
  prefeitura: "Conte o município, quem cuida da Defesa Civil e o que gostaria de ver no painel.",
  empresa: "Conte quantos ativos quer acompanhar (lojas, obras, torres, fazendas) e em quais cidades.",
  outro: "Escreva a sua mensagem.",
};

/** Formulário da página /contato: envia por e-mail para a caixa do Saracura (ver actions.ts). */
export function ContactForm({ assunto: inicial = "prefeitura" }: { assunto?: Assunto }) {
  const [state, action, pending] = useActionState(enviarContato, null);
  const [assunto, setAssunto] = useState<Assunto>(inicial);

  if (state?.enviado)
    return (
      <div className="sr-form-msg sr-form-ok" role="status">
        <p>
          <strong>Mensagem enviada.</strong> Respondemos no e-mail que você informou.
        </p>
      </div>
    );

  const org = ORGANIZACAO[assunto];
  return (
    <form action={action} className="sr-form sr-contact-form">
      <label>
        Assunto
        <select name="assunto" value={assunto} onChange={(e) => setAssunto(e.target.value as Assunto)}>
          {(Object.keys(ASSUNTO_LABEL) as Assunto[]).map((a) => (
            <option key={a} value={a}>
              {ASSUNTO_LABEL[a]}
            </option>
          ))}
        </select>
      </label>
      <div className="sr-contact-row">
        <label>
          Nome
          <input name="nome" autoComplete="name" required maxLength={120} />
        </label>
        <label>
          {org.label}
          <input
            name="organizacao"
            autoComplete="organization"
            required={assunto !== "outro"}
            maxLength={160}
            placeholder={org.placeholder}
          />
        </label>
      </div>
      <div className="sr-contact-row">
        <label>
          E-mail
          <input name="email" type="email" autoComplete="email" required maxLength={200} />
        </label>
        <label>
          Telefone ou WhatsApp (opcional)
          <input name="telefone" type="tel" autoComplete="tel" maxLength={40} />
        </label>
      </div>
      {assunto === "prefeitura" && (
        <label>
          Município e estado
          <input name="municipio" maxLength={120} placeholder="Ex.: Petrópolis (RJ)" />
        </label>
      )}
      <label>
        Mensagem
        <textarea name="mensagem" rows={6} required minLength={10} maxLength={4000} placeholder={MENSAGEM[assunto]} />
      </label>
      {/* Armadilha para robô: escondido de quem vê a página e de leitores de tela */}
      <div className="sr-visually-hidden" aria-hidden="true">
        <label>
          Site
          <input name="site" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {state?.erro && (
        <p className="sr-form-msg sr-form-erro" role="alert">
          {state.erro}
        </p>
      )}
      <div className="sr-form-actions">
        <button type="submit" className="sr-button" disabled={pending}>
          {pending ? "Enviando…" : "Enviar mensagem"}
        </button>
        <span className="sr-small sr-muted">
          Ou escreva para <a href={`mailto:${CONTATO_EMAIL}`}>{CONTATO_EMAIL}</a>.
        </span>
      </div>
    </form>
  );
}
