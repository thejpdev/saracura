import Link from "next/link";
import { NotConfigured } from "@/components/not-configured";
import { isConfigured, listMunicipalities } from "@/lib/data";

export async function MunicipalityList() {
  if (!isConfigured()) return <NotConfigured />;
  let list;
  try {
    list = await listMunicipalities();
  } catch (e) {
    console.error(e);
    return (
      <p className="sr-empty" role="alert">
        Não foi possível ler o banco agora. Confira <code>SUPABASE_URL</code> e <code>SUPABASE_ANON_KEY</code> no{" "}
        <code>.env</code>.
      </p>
    );
  }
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
