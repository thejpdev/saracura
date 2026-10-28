"use client";

import { useActionState, useState } from "react";
import { salvarPlano, type ActionState } from "@/app/painel/actions";

/**
 * Lista de ações de um nível do plano: uma por linha, com adicionar, remover e mudar a ordem.
 * Tudo fica no navegador até a pessoa clicar em Salvar.
 */
export function PlanEditor({
  org,
  nivel,
  inicial,
  sugestao,
  podeEditar,
  rodape,
}: {
  org: string;
  nivel: string;
  inicial: string[];
  sugestao: string[];
  podeEditar: boolean;
  rodape: string;
}) {
  const [itens, setItens] = useState(inicial);
  const [novo, setNovo] = useState("");
  const [salvo, setSalvo] = useState(inicial);
  const [state, run, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const r = await salvarPlano(prev, form);
    if (!r?.erro) {
      const l = form
        .getAll("item")
        .map((v) => String(v).trim())
        .filter(Boolean);
      setSalvo(l);
      setItens(l);
      setNovo("");
    }
    return r;
  }, null);
  const mudou = itens.join("\n") !== salvo.join("\n") || novo.trim() !== "";

  const mover = (i: number, d: number) =>
    setItens((l) => {
      const c = [...l];
      [c[i], c[i + d]] = [c[i + d], c[i]];
      return c;
    });
  const adicionar = () => {
    const t = novo.trim();
    if (!t) return;
    setItens((l) => [...l, t]);
    setNovo("");
  };

  if (!podeEditar)
    return itens.length ? (
      <ol className="sr-plan-list">
        {itens.map((t, i) => (
          <li key={i} className="sr-plan-item">
            <span className="sr-plan-num">{i + 1}</span>
            <span className="sr-plan-text">{t}</span>
          </li>
        ))}
      </ol>
    ) : (
      <p className="sr-small sr-muted">Nenhuma ação cadastrada para este nível.</p>
    );

  return (
    <form action={run} className="sr-plan-form">
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="nivel" value={nivel} />
      {itens.length > 0 ? (
        <ol className="sr-plan-list">
          {itens.map((t, i) => (
            <li key={i} className="sr-plan-item">
              <span className="sr-plan-num">{i + 1}</span>
              <input
                name="item"
                value={t}
                onChange={(e) => setItens((l) => l.map((x, j) => (j === i ? e.target.value : x)))}
                aria-label={`Ação ${i + 1}`}
              />
              <span className="sr-plan-tools">
                <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir">
                  ↑
                </button>
                <button type="button" onClick={() => mover(i, 1)} disabled={i === itens.length - 1} aria-label="Descer">
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => setItens((l) => l.filter((_, j) => j !== i))}
                  aria-label={`Remover a ação ${i + 1}`}
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="sr-plan-empty">
          <p className="sr-small sr-muted">Nenhuma ação ainda.</p>
          <button type="button" className="sr-link-button" onClick={() => setItens(sugestao)}>
            Começar pela sugestão do Saracura ({sugestao.length} ações)
          </button>
        </div>
      )}

      <div className="sr-plan-add">
        <input
          name="item"
          value={novo}
          onChange={(e) => setNovo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              adicionar();
            }
          }}
          placeholder="Nova ação, ex.: avisar a escola do bairro"
          aria-label="Nova ação"
        />
        <button type="button" className="sr-button sr-button-ghost sr-button-sm" onClick={adicionar}>
          Adicionar
        </button>
      </div>

      <div className="sr-plan-foot">
        <p className="sr-small sr-muted" role="status">
          {pending ? "Salvando…" : state?.erro ? "" : mudou ? "Alterações não salvas" : (state?.aviso ?? rodape)}
        </p>
        <button type="submit" className="sr-button sr-button-sm" disabled={pending || !mudou}>
          Salvar
        </button>
      </div>
      {state?.erro && (
        <p className="sr-form-msg sr-form-erro" role="alert">
          {state.erro}
        </p>
      )}
    </form>
  );
}
