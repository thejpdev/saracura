import Link from "next/link";
import { RainChart } from "@/components/rain-chart";
import { getRainHistory } from "@/lib/data";

/**
 * Cartão "Chuva" das páginas de município e setor: 72 h por hora ou 30 dias por dia (?chuva=30d).
 * As abas são links comuns, sem JavaScript.
 */
export async function RainSection({
  alvo,
  periodo,
  href,
  nome,
}: {
  alvo: { ibge?: string; area?: string };
  periodo: string | string[] | undefined;
  /** Endereço da página, para montar os links das abas (pode já ter ?setor=...). */
  href: string;
  nome: string;
}) {
  const dias = periodo === "30d" ? 30 : 3;
  const h = await getRainHistory(alvo, dias);
  if (!h) return null;
  const sep = href.includes("?") ? "&" : "?";

  let origem: string;
  if (h.base === "setor") {
    origem = h.estacoes_usadas
      ? `Média de ${h.estacoes_usadas} ${h.estacoes_usadas === 1 ? "estação" : "estações"} a até 10 km, com mais peso para a mais perto (o mesmo cálculo do nível).`
      : "Nenhuma estação a até 10 km: a chuva deste setor não é medida.";
  } else {
    origem = h.estacao
      ? `Estação ${h.estacao.nome ?? h.estacao.codigo} (${h.estacao.provedor.toUpperCase()}), a mais chuvosa de ${h.estacoes_municipio} ${h.estacoes_municipio === 1 ? "estação" : "estações"} do município no período.`
      : "Nenhuma estação do município mandou leitura no período.";
  }

  return (
    <section className="sr-card" id="chuva" aria-labelledby="chuva-titulo">
      <div className="sr-row">
        <h2 id="chuva-titulo">Chuva {dias === 30 ? "nos últimos 30 dias" : "nas últimas 72 horas"}</h2>
        <nav className="sr-seg" aria-label="Período do gráfico">
          <Link href={`${href}#chuva`} aria-current={dias === 3 ? "page" : undefined} scroll={false}>
            72 h, por hora
          </Link>
          <Link href={`${href}${sep}chuva=30d#chuva`} aria-current={dias === 30 ? "page" : undefined} scroll={false}>
            30 dias, por dia
          </Link>
        </nav>
      </div>
      <p className="sr-muted sr-small">{origem}</p>
      {(h.base === "setor" ? h.estacoes_usadas : h.estacao) ? (
        <RainChart
          pontos={h.pontos}
          resolucao={h.resolucao}
          label={`Chuva ${dias === 30 ? "por dia nos últimos 30 dias" : "por hora nas últimas 72 horas"} em ${nome}`}
        />
      ) : null}
      {dias === 30 && (
        <p className="sr-muted sr-small">
          Dias de muita chuva seguidos deixam o solo encharcado: a mesma chuva de hoje pesa mais depois deles.
        </p>
      )}
    </section>
  );
}
