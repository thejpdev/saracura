"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { enviarFoto } from "@/app/painel/actions";

const LADO_MAX = 1600;

/** Reduz a foto no próprio aparelho (lado maior 1600 px, JPEG): sobe rápido mesmo no 4G fraco. */
async function reduzir(file: File): Promise<File> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * k);
    canvas.height = Math.round(img.height * k);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.8));
    return blob ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : file;
  } catch {
    // formato que o navegador não abre: vai o original, e o servidor confere o tamanho
    return file;
  }
}

type Envio = {
  id: string;
  preview: string;
  legenda: string;
  foto?: File;
  estado: "preparando" | "enviando" | "erro";
  erro?: string;
};

/**
 * Botão "Adicionar foto": no celular oferece câmera ou galeria. Cada foto aparece na hora como miniatura
 * "enviando"; se a internet cair, fica com "tentar de novo" e nada se perde.
 */
export function PhotoUpload({
  org,
  incidente,
  acao,
  compacto = false,
}: {
  org: string;
  incidente: string;
  /** Ação do checklist a que as fotos pertencem. */
  acao?: string;
  /** Versão pequena, para a linha de cada ação. */
  compacto?: boolean;
}) {
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [legenda, setLegenda] = useState("");
  const [envios, setEnvios] = useState<Envio[]>([]);
  const muda = (id: string, d: Partial<Envio>) => setEnvios((l) => l.map((e) => (e.id === id ? { ...e, ...d } : e)));

  async function enviar(e: Envio, foto: File) {
    muda(e.id, { estado: "enviando", foto, erro: undefined });
    const form = new FormData();
    form.set("org", org);
    form.set("incidente", incidente);
    if (acao) form.set("acao", acao);
    form.set("legenda", e.legenda);
    form.set("foto", foto);
    const r = await enviarFoto(form).catch(() => ({ erro: "Sem conexão. A foto não foi enviada." }));
    if (r?.erro) return muda(e.id, { estado: "erro", erro: r.erro });
    setEnvios((l) => l.filter((x) => x.id !== e.id));
    URL.revokeObjectURL(e.preview);
    router.refresh();
  }

  async function escolher(files: FileList | null) {
    if (!files?.length) return;
    const lista = Array.from(files);
    const novos: Envio[] = lista.map((f) => ({
      id: crypto.randomUUID(),
      preview: URL.createObjectURL(f),
      legenda,
      estado: "preparando",
    }));
    setEnvios((l) => [...l, ...novos]);
    if (input.current) input.current.value = "";
    setLegenda("");
    for (const [i, n] of novos.entries()) await enviar(n, await reduzir(lista[i]));
  }

  return (
    <div className={compacto ? "sr-photo-up is-compact" : "sr-photo-up"}>
      <div className="sr-photo-up-row">
        {!compacto && (
          <input
            value={legenda}
            onChange={(e) => setLegenda(e.target.value)}
            placeholder="Legenda (opcional), ex.: barranco cedeu na rua 3"
            aria-label="Legenda das próximas fotos"
            maxLength={300}
          />
        )}
        <label htmlFor={inputId} className={compacto ? "sr-link-button sr-small" : "sr-button sr-button-ghost"}>
          {compacto ? "+ foto" : "Adicionar foto"}
        </label>
        <input
          ref={input}
          id={inputId}
          type="file"
          accept="image/*"
          multiple
          className="sr-visually-hidden"
          onChange={(e) => escolher(e.target.files)}
        />
      </div>
      {envios.length > 0 && (
        <ul className="sr-photo-pending" aria-live="polite">
          {envios.map((e) => (
            <li key={e.id} className={`is-${e.estado}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- prévia local (blob:) */}
              <img src={e.preview} alt="" />
              {e.estado === "erro" ? (
                <span>
                  <span className="sr-small">{e.erro}</span>{" "}
                  {e.foto && (
                    <button type="button" className="sr-link-button sr-small" onClick={() => enviar(e, e.foto!)}>
                      Tentar de novo
                    </button>
                  )}
                </span>
              ) : (
                <span className="sr-small sr-muted">Enviando…</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
