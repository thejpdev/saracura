"use client";

import { useRouter } from "next/navigation";

/** Troca de município na sala de situação do painel (só os municípios do cliente). */
export function MunicipioSwitch({ options, current }: { options: { slug: string; label: string }[]; current: string }) {
  const router = useRouter();
  return (
    <label className="sr-sala-switch">
      <span className="sr-visually-hidden">Município</span>
      <select value={current} onChange={(e) => router.push(`/painel/sala?m=${e.target.value}`)}>
        {options.map((o) => (
          <option key={o.slug} value={o.slug}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
