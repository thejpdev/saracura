import { LEVEL_META } from "@saracura/core";
import type { ReactNode } from "react";
import { dateTime } from "@/lib/format";
import type { IncidentAiSummary } from "@/lib/types";

/**
 * Resumo da situação escrito por IA (migrations 34 e 35): o mais novo em destaque e, no relatório, os anteriores.
 * Sempre identificado como criado por IA.
 */
export function AiSummary({
  resumos,
  todos = false,
  acao,
}: {
  resumos: IncidentAiSummary[];
  todos?: boolean;
  /** Botão "Gerar resumo agora", quando a pessoa pode pedir. */
  acao?: ReactNode;
}) {
  const [atual, ...antes] = resumos;
  return (
    <div className="sr-ai">
      <div className="sr-ai-head">
        <div className="sr-ai-title">
          <h2 id="resumo-ia">Resumo da situação</h2>
          <span className="sr-ai-tag">
            <span aria-hidden="true">✦</span> Criado por IA
          </span>
        </div>
        {acao}
      </div>
      {atual ? (
        <Resumo r={atual} />
      ) : (
        <p className="sr-muted">
          Ainda não há resumo desta ocorrência. Ele é escrito sozinho em poucos minutos, ou na hora pelo botão.
        </p>
      )}
      {todos &&
        antes.map((r) => (
          <div key={`${r.nivel}-${r.gerado_em}`} className="sr-ai-antes">
            <h3 className="sr-small">Antes, em {LEVEL_META[r.nivel].label.toLowerCase()}</h3>
            <Resumo r={r} />
          </div>
        ))}
      <p className="sr-ai-nota">
        Resumo criado por inteligência artificial a partir dos dados desta ocorrência. Confira antes de agir.
      </p>
    </div>
  );
}

function Resumo({ r }: { r: IncidentAiSummary }) {
  return (
    <>
      <p className="sr-ai-texto">{r.resumo}</p>
      {r.passos.length > 0 && (
        <>
          <h3 className="sr-ai-sub">Próximos passos sugeridos</h3>
          <ol className="sr-ai-passos">
            {r.passos.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ol>
        </>
      )}
      <p className="sr-ai-quando">
        {dateTime(r.gerado_em)} · ocorrência em {LEVEL_META[r.nivel].label.toLowerCase()}
      </p>
    </>
  );
}
