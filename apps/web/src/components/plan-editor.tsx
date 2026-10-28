"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useActionState, useId, useState } from "react";
import { salvarPlano, type ActionState } from "@/app/painel/actions";
import { useActionToast } from "@/components/toast";

type Item = { id: string; texto: string };
// ids só para o arrastar saber quem é quem (não vão para o HTML nem para o banco)
let seq = 0;
const comId = (l: string[]): Item[] => l.map((texto) => ({ id: `acao-${seq++}`, texto }));

/**
 * Lista de ações de um nível do plano: uma por linha, com adicionar, remover e arrastar para mudar a ordem
 * (pela alça, com o mouse, o dedo ou o teclado: espaço e setas). Tudo fica no navegador até a pessoa clicar em
 * Salvar.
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
  const base = useId();
  const [itens, setItens] = useState<Item[]>(() => comId(inicial));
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
      setItens(comId(l));
      setNovo("");
    }
    return r;
  }, null);
  // O "salvo" aparece no rodapé; erro vira aviso
  useActionToast(state?.erro ? state : null);
  const textos = itens.map((i) => i.texto);
  const mudou = textos.join("\n") !== salvo.join("\n") || novo.trim() !== "";

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const soltar = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setItens((l) => arrayMove(l, l.findIndex((x) => x.id === active.id), l.findIndex((x) => x.id === over.id)));
  };
  const adicionar = () => {
    const t = novo.trim();
    if (!t) return;
    setItens((l) => [...l, ...comId([t])]);
    setNovo("");
  };

  if (!podeEditar)
    return itens.length ? (
      <ol className="sr-plan-list">
        {itens.map((t, i) => (
          <li key={t.id} className="sr-plan-item">
            <span className="sr-plan-num">{i + 1}</span>
            <span className="sr-plan-text">{t.texto}</span>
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
        <DndContext id={base} sensors={sensors} collisionDetection={closestCenter} onDragEnd={soltar}>
          <SortableContext items={itens} strategy={verticalListSortingStrategy}>
            <ol className="sr-plan-list">
              {itens.map((t, i) => (
                <Acao
                  key={t.id}
                  item={t}
                  n={i + 1}
                  onChange={(v) => setItens((l) => l.map((x) => (x.id === t.id ? { ...x, texto: v } : x)))}
                  onRemove={() => setItens((l) => l.filter((x) => x.id !== t.id))}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      ) : (
        <div className="sr-plan-empty">
          <p className="sr-small sr-muted">Nenhuma ação ainda.</p>
          <button type="button" className="sr-link-button" onClick={() => setItens(comId(sugestao))}>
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
    </form>
  );
}

function Acao({
  item,
  n,
  onChange,
  onRemove,
}: {
  item: Item;
  n: number;
  onChange: (v: string) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  return (
    <li
      ref={setNodeRef}
      className="sr-plan-item is-edit"
      data-dragging={isDragging || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="sr-plan-handle"
        aria-label={`Arrastar a ação ${n} para mudar a ordem`}
        {...attributes}
        {...listeners}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {[8, 16].flatMap((x) => [6, 12, 18].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" />))}
        </svg>
      </button>
      <span className="sr-plan-num">{n}</span>
      <input name="item" value={item.texto} onChange={(e) => onChange(e.target.value)} aria-label={`Ação ${n}`} />
      <span className="sr-plan-tools">
        <button type="button" onClick={onRemove} aria-label={`Remover a ação ${n}`}>
          ✕
        </button>
      </span>
    </li>
  );
}
