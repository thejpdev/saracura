import Link from "next/link";
import { NotConfigured } from "@/components/not-configured";
import { isConfigured, listMunicipalities } from "@/lib/data";

export async function MunicipalityList() {
  if (!isConfigured()) return <NotConfigured />;
  const list = await listMunicipalities();
  if (list.length === 0) {
    return (
      <p className="sr-empty" role="status">
        Nenhum município com áreas de risco carregadas ainda. Assim que o worker importar a setorização do SGB,
        eles aparecem aqui.
      </p>
    );
  }
  return (
    <ul className="sr-mun-list">
      {list.map((m) => (
        <li key={m.ibge_code}>
          <Link href={`/${m.slug}`}>
            {m.nome} <span className="sr-muted">{m.uf}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
