import Link from "next/link";
import { anomaliaTexto } from "@/components/enso-visuals";
import { getDisasters, getEnso } from "@/lib/data";
import { FASE_LABEL, IMPACTO_LABEL, IMPACTO_UF, cidadeEmElNino, episodiosElNino, situacaoAtual } from "@/lib/enso";
import { num } from "@/lib/format";

/**
 * "Temporada El Niño" no início do painel: fase de agora, o que a região costuma enfrentar e o que o município
 * registrou em 2015–16 e 2023–24, com a lista de preparação. Só leituras públicas em cache (ONI e Atlas).
 */
export async function EnsoSeasonCard({ ibge, nome, uf, slug }: { ibge: string; nome: string; uf: string; slug: string }) {
  const [serie, h] = await Promise.all([getEnso(), getDisasters(ibge)]);
  const s = situacaoAtual(serie);
  const eps = episodiosElNino(serie);
  const c = cidadeEmElNino(h, eps);
  const ref = (c?.episodios ?? []).filter((e) => e.inicio >= "2014");
  const impacto = IMPACTO_UF[uf];
  const media = c ? c.taxa.chuva.outros + c.taxa.seca.outros : null;
  const passos = [
    { href: "/painel/alertas", texto: "Revisar os limiares de chuva e as cotas dos rios" },
    {
      href: "/painel/plano",
      texto: impacto === "seca" ? "Incluir estiagem e falta de água no plano de contingência" : "Revisar o plano de contingência de cada nível",
    },
    { href: "/painel/locais", texto: "Conferir os abrigos: vagas, endereço e responsável" },
    { href: "/painel/contatos", texto: "Atualizar quem recebe os avisos por e-mail" },
    { href: `/painel/campanha?m=${slug}`, texto: "Divulgar o Kit 72 horas e o cadastro no SMS 40199" },
  ];
  return (
    <section className="sr-card sr-enso-card" aria-labelledby="temporada">
      <div className="sr-row">
        <h2 id="temporada">Temporada El Niño</h2>
        <Link href={`/el-nino/${slug}`} className="sr-small">
          Histórico completo
        </Link>
      </div>
      <p>
        {s ? (
          <>
            Agora: <strong>{FASE_LABEL[s.fase]}{s.intensidade ? ` ${s.intensidade}` : ""}</strong> ({anomaliaTexto(s.anomalia)} no
            trimestre de {s.periodo}).{" "}
          </>
        ) : null}
        {impacto && (
          <>
            Em {uf}, o El Niño costuma trazer <strong>{IMPACTO_LABEL[impacto].toLowerCase()}</strong>.
          </>
        )}
      </p>
      {ref.length > 0 && (
        <table className="sr-table sr-enso-tabela">
          <caption className="sr-visually-hidden">Registros de desastre em {nome} nos últimos episódios fortes</caption>
          <thead>
            <tr>
              <th scope="col">Episódio</th>
              <th scope="col">Pico</th>
              <th scope="col">Registros em {nome}</th>
              <th scope="col">Desabrigados</th>
            </tr>
          </thead>
          <tbody>
            {s && s.fase === "el_nino" && (
              <tr>
                <th scope="row">Agora</th>
                <td>{anomaliaTexto(s.anomalia)}</td>
                <td className="sr-muted">em curso</td>
                <td className="sr-muted">–</td>
              </tr>
            )}
            {ref.map((e) => (
              <tr key={e.inicio}>
                <th scope="row">{e.rotulo}</th>
                <td>{anomaliaTexto(e.pico)}</td>
                <td>{num(e.chuva + e.seca)}</td>
                <td>{num(e.desabrigados)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {media != null && (
        <p className="sr-small sr-muted">
          Fora dos anos de El Niño forte, {nome} tem em média {media.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}{" "}
          registros de desastre ligados a chuva ou seca por ano (Atlas Digital de Desastres).
        </p>
      )}
      <h3 className="sr-enso-card-sub">Preparação</h3>
      <ul className="sr-enso-passos">
        {passos.map((p) => (
          <li key={p.href}>
            <Link href={p.href}>{p.texto}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
