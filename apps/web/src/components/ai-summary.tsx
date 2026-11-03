import { LEVEL_META } from "@saracura/core";
import { dateTime } from "@/lib/format";
import type { IncidentAiSummary } from "@/lib/types";

/**
 * Resumo da situação escrito por IA (migration 34): o mais novo em destaque e, no relatório, os anteriores.
 * Sempre com o aviso de que é apoio para a equipe, não alerta oficial.
 */
export function AiSummary({ resumos, todos = false }: { resumos: IncidentAiSummary[]; todos?: boolean }) {
  const [atual, ...antes] = resumos;
  if (!atual) return null;
  return (
    <>
      <Resumo r={atual} />
      {todos &&
        antes.map((r) => (
          <div key={`${r.nivel}-${r.gerado_em}`}>
            <h3 className="sr-small">Antes, em {LEVEL_META[r.nivel].label.toLowerCase()}</h3>
            <Resumo r={r} />
          </div>
        ))}
      <p className="sr-small sr-muted">
        Texto escrito por inteligência artificial ({atual.modelo ?? "modelo de linguagem"}) a partir dos dados desta
        ocorrência no Saracura. É apoio para a equipe e pode conter erros: confira antes de agir. Não é alerta oficial.
      </p>
    </>
  );
}

function Resumo({ r }: { r: IncidentAiSummary }) {
  return (
    <>
      <p>{r.resumo}</p>
      {r.passos.length > 0 && (
        <>
          <p className="sr-small">
            <strong>Próximos passos sugeridos</strong>
          </p>
          <ol className="sr-small">
            {r.passos.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ol>
        </>
      )}
      <p className="sr-small sr-muted">
        Gerado em {dateTime(r.gerado_em)}, com a ocorrência em {LEVEL_META[r.nivel].label.toLowerCase()}.
      </p>
    </>
  );
}
