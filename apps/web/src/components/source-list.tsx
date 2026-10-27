import Link from "next/link";
import { Freshness } from "@/components/freshness";
import type { SourceFreshness } from "@/lib/types";

/** Nome que qualquer pessoa entende, com a sigla do órgão entre parênteses. */
export const SOURCE_LABEL: Record<string, string> = {
  cemaden: "Chuva nos pluviômetros (CEMADEN)",
  inmet: "Avisos meteorológicos (INMET)",
  ana: "Chuva e nível dos rios (ANA)",
  sgb: "Áreas de risco (Serviço Geológico do Brasil)",
};

export const HEALTH_LABEL: Record<SourceFreshness["saude"], string> = {
  ok: "em dia",
  atrasada: "atrasada",
  sem_dados: "sem coleta",
  desativada: "desligada",
};

export function SourceList({ frescor, link = true }: { frescor: SourceFreshness[]; link?: boolean }) {
  return (
    <>
      <ul className="sr-sources">
        {frescor.map((f) => (
          <li key={f.fonte}>
            <span className={`sr-dot sr-dot-${f.saude}`} aria-hidden="true" />
            <span>{SOURCE_LABEL[f.provedor] ?? f.provedor.toUpperCase()}</span>
            <span className="sr-muted">
              {f.provedor === "sgb" ? (
                "base cadastral"
              ) : f.saude === "sem_dados" ? (
                "sem coleta"
              ) : (
                <>
                  {HEALTH_LABEL[f.saude]} · <Freshness ts={f.dado_mais_recente} prefix="dado" />
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {link && (
        <p className="sr-small">
          <Link href="/fontes">Ver a saúde das fontes</Link> · <Link href="/metodologia">Como calculamos</Link>
        </p>
      )}
    </>
  );
}
