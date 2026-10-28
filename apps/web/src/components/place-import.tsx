"use client";

import { useState, useTransition } from "react";
import { importarLocais, type LinhaImportada, type ResultadoImportacao } from "@/app/painel/actions";
import { toast } from "@/components/toast";

const sem = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();

// Nomes de coluna aceitos (sem acento, minúsculos)
const COLUNAS: Record<keyof Omit<LinhaImportada, "linha"> | "coord", string[]> = {
  nome: ["nome", "name", "local", "ativo", "unidade"],
  lat: ["lat", "latitude"],
  lon: ["lon", "lng", "long", "longitude"],
  coord: ["coordenadas", "coordenada", "localizacao", "lat,lon", "lat, lon"],
  tipo: ["tipo"],
  subtipo: ["descricao", "subtipo", "categoria"],
  endereco: ["endereco", "address"],
};
const TIPOS: Record<string, string> = {
  abrigo: "abrigo",
  escola: "escola",
  saude: "saude",
  ativo: "ativo_empresa",
  ativo_empresa: "ativo_empresa",
  "ativo da empresa": "ativo_empresa",
  outro: "outro",
};

/** Divide uma linha de CSV respeitando aspas ("Rua A, 10"). */
function campos(linha: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') {
      if (aspas && linha[i + 1] === '"') {
        cur += '"';
        i++;
      } else aspas = !aspas;
    } else if (c === sep && !aspas) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/**
 * Lê a planilha (CSV do Excel ou do Google Planilhas, com ; , ou tab). Precisa de uma coluna de nome e da
 * localização: latitude e longitude separadas ou uma coluna "coordenadas" como o Google Maps copia.
 */
function ler(texto: string): { linhas: LinhaImportada[]; problema?: string } {
  const brutas = texto.replace(/^﻿/, "").split(/\r?\n/);
  const cab = brutas[0] ?? "";
  const sep = ["\t", ";", ","].map((s) => [s, cab.split(s).length] as const).toSorted((a, b) => b[1] - a[1])[0][0];
  const nomes = campos(cab, sep).map(sem);
  const idx = (k: keyof typeof COLUNAS) => nomes.findIndex((n) => COLUNAS[k].includes(n));
  const i = { nome: idx("nome"), lat: idx("lat"), lon: idx("lon"), coord: idx("coord"), tipo: idx("tipo"), subtipo: idx("subtipo"), endereco: idx("endereco") };
  if (i.nome < 0) return { linhas: [], problema: "Não achei a coluna de nome. A primeira linha precisa ter os títulos, como: nome; latitude; longitude." };
  if ((i.lat < 0 || i.lon < 0) && i.coord < 0)
    return { linhas: [], problema: "Não achei a localização. Use as colunas latitude e longitude, ou uma coluna coordenadas (ex.: -22.51, -43.18)." };
  const num = (v: string | undefined) => (v ?? "").replace(",", ".").trim();
  const linhas: LinhaImportada[] = [];
  brutas.slice(1).forEach((l, k) => {
    if (!l.trim()) return;
    const c = campos(l, sep);
    let lat = num(c[i.lat]);
    let lon = num(c[i.lon]);
    if ((!lat || !lon) && i.coord >= 0) {
      // "-22.51, -43.18" (Google Maps) ou "-22,51; -43,18"
      const m = (c[i.coord] ?? "").match(/(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)/);
      if (m) [lat, lon] = [num(m[1]), num(m[2])];
    }
    linhas.push({
      linha: k + 2,
      nome: c[i.nome] ?? "",
      lat,
      lon,
      tipo: i.tipo >= 0 ? TIPOS[sem(c[i.tipo] ?? "")] : undefined,
      subtipo: i.subtipo >= 0 ? c[i.subtipo] : undefined,
      endereco: i.endereco >= 0 ? c[i.endereco] : undefined,
    });
  });
  if (linhas.length === 0) return { linhas, problema: "A planilha não tem linhas depois dos títulos." };
  return { linhas };
}

const MODELO = "nome;latitude;longitude;descricao;endereco\nCD Petrópolis;-22.5112;-43.1779;Centro de distribuição;Rua do Imperador, 100";

/** Importa vários locais de uma vez a partir de uma planilha CSV: lê no navegador, mostra uma prévia e envia. */
export function PlaceImport({ orgId, empresa }: { orgId: string; empresa: boolean }) {
  const [lidas, setLidas] = useState<LinhaImportada[]>([]);
  const [problema, setProblema] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const [enviando, start] = useTransition();

  const carregar = (texto: string) => {
    const r = ler(texto);
    setLidas(r.linhas);
    setProblema(r.problema ?? null);
    setResultado(null);
  };

  const enviar = () =>
    start(async () => {
      const r = await importarLocais(
        orgId,
        lidas.map((l) => ({ ...l, tipo: l.tipo ?? (empresa ? "ativo_empresa" : "outro") })),
      );
      if (r.erro) return toast("erro", r.erro);
      const res = r.resultado!;
      setResultado(res);
      setLidas([]);
      toast(
        res.criados > 0 ? "ok" : "erro",
        `${res.criados} ${res.criados === 1 ? "local importado" : "locais importados"}` +
          (res.repetidos ? `, ${res.repetidos} já existiam` : "") +
          (res.erros.length ? `, ${res.erros.length} com problema` : "") +
          ".",
      );
    });

  return (
    <div className="sr-import">
      <p className="sr-small sr-muted">
        Salve a planilha como CSV (no Excel: Arquivo, Salvar como, CSV). A primeira linha tem os títulos: <strong>nome</strong>,{" "}
        <strong>latitude</strong> e <strong>longitude</strong> (ou <strong>coordenadas</strong>, como o Google Maps copia), e se
        quiser <strong>descricao</strong>, <strong>endereco</strong> e <strong>tipo</strong>. Importar a mesma planilha de novo
        não duplica.
      </p>
      <div className="sr-import-src">
        <label className="sr-button sr-button-ghost sr-button-sm">
          Escolher arquivo CSV
          <input
            type="file"
            accept=".csv,.txt,text/csv"
            className="sr-visually-hidden"
            onChange={async (e) => {
              const input = e.currentTarget;
              const f = input.files?.[0];
              input.value = "";
              if (f) carregar(await f.text());
            }}
          />
        </label>
        <span className="sr-small sr-muted">ou cole as linhas aqui embaixo</span>
      </div>
      <textarea
        className="sr-import-text"
        rows={4}
        placeholder={MODELO}
        aria-label="Linhas da planilha"
        onChange={(e) => (e.target.value.trim() ? carregar(e.target.value) : carregar(""))}
      />
      {problema && lidas.length === 0 && <p className="sr-form-msg sr-form-erro">{problema}</p>}
      {lidas.length > 0 && (
        <div className="sr-import-preview">
          <div className="sr-table-wrap">
            <table className="sr-table">
              <thead>
                <tr>
                  <th scope="col">Linha</th>
                  <th scope="col">Nome</th>
                  <th scope="col">Localização</th>
                  <th scope="col">Descrição</th>
                </tr>
              </thead>
              <tbody>
                {lidas.slice(0, 5).map((l) => (
                  <tr key={l.linha}>
                    <td>{l.linha}</td>
                    <td>{l.nome || <span className="sr-muted">sem nome</span>}</td>
                    <td>{l.lat && l.lon ? `${l.lat}, ${l.lon}` : <span className="sr-muted">sem localização</span>}</td>
                    <td>{l.subtipo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lidas.length > 5 && <p className="sr-small sr-muted">E mais {lidas.length - 5} linhas.</p>}
          <button type="button" className="sr-button" onClick={enviar} disabled={enviando || lidas.length > 2000}>
            {enviando ? "Importando…" : `Importar ${lidas.length} ${lidas.length === 1 ? "local" : "locais"}`}
          </button>
          {lidas.length > 2000 && <p className="sr-small sr-muted">Divida em partes de até 2.000 linhas.</p>}
        </div>
      )}
      {resultado && resultado.erros.length > 0 && (
        <div className="sr-import-erros">
          <p className="sr-small">
            <strong>Linhas que ficaram de fora</strong> (corrija na planilha e importe de novo):
          </p>
          <ul className="sr-small">
            {resultado.erros.slice(0, 50).map((e) => (
              <li key={e.linha}>
                Linha {e.linha}: {e.erro}
              </li>
            ))}
          </ul>
          {resultado.erros.length > 50 && <p className="sr-small sr-muted">E mais {resultado.erros.length - 50}.</p>}
        </div>
      )}
    </div>
  );
}
