"use client";

import { useRouter } from "next/navigation";
import { UF_NOME } from "@/lib/uf";

/** Escolha do estado na página "Acontecendo agora". No teclado, digitar o nome pula para o estado. */
export function UfSelect({ atual }: { atual: string | null }) {
  const router = useRouter();
  const ufs = Object.entries(UF_NOME).sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  return (
    <label className="sr-uf-select">
      <span>Estado</span>
      <select
        value={atual ?? ""}
        onChange={(e) => router.push(e.target.value ? `/agora?uf=${e.target.value.toLowerCase()}` : "/agora")}
      >
        <option value="">Brasil inteiro</option>
        {ufs.map(([uf, nome]) => (
          <option key={uf} value={uf}>
            {nome} ({uf})
          </option>
        ))}
      </select>
    </label>
  );
}
