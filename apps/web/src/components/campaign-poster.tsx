"use client";

import { useEffect, useState } from "react";

type Abrigo = { id: string; nome: string; endereco: string | null };

/** Itens que cabem no cartaz; a lista completa está na página do QR code. */
const ESSENCIAIS = [
  "Água: 4 litros por pessoa por dia",
  "Comida que não precisa cozinhar",
  "Remédios e cópia das receitas",
  "Lanterna, rádio e pilhas",
  "Carregador portátil do celular",
  "Documentos em saco plástico",
  "Roupa, coberta e capa de chuva",
  "Itens de bebês, idosos e animais",
];
const POR_RISCO: Record<string, string> = {
  inundacao: "Botas de borracha e sacos para proteger documentos",
  deslizamento: "Mochila pronta perto da porta e rota de saída combinada",
  seca: "Reservatório de água limpo e tampado",
};

/**
 * Cartaz do Kit 72 horas, montado no navegador: QR code, brasão e impressão saem daqui, sem nenhum processamento no
 * servidor. O QR aponta para a página pública do kit (já em cache), que mostra a lista completa e os abrigos.
 */
export function CampaignPoster({
  url,
  municipio,
  orgao,
  abrigos,
  riscos,
}: {
  url: string;
  municipio: string;
  orgao: string;
  abrigos: Abrigo[];
  riscos: string[];
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [qrPng, setQrPng] = useState<string | null>(null);
  const [brasao, setBrasao] = useState<string | null>(null);
  const [titulo, setTitulo] = useState("Sua família está pronta para 72 horas?");
  const [assinatura, setAssinatura] = useState(orgao);
  const [erroImg, setErroImg] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    import("qrcode").then(async (QR) => {
      const svg = await QR.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
      const png = await QR.toDataURL(url, { margin: 2, width: 1024, errorCorrectionLevel: "M" });
      if (vivo) {
        setQr(svg);
        setQrPng(png);
      }
    });
    return () => {
      vivo = false;
    };
  }, [url]);

  const lerBrasao = (f: File | undefined) => {
    setErroImg(null);
    if (!f) return;
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(f.type)) return setErroImg("Use uma imagem PNG, JPG, SVG ou WebP.");
    if (f.size > 3_000_000) return setErroImg("A imagem passa de 3 MB. Use uma versão menor do brasão.");
    const r = new FileReader();
    r.onload = () => setBrasao(typeof r.result === "string" ? r.result : null);
    r.readAsDataURL(f);
  };

  const extras = riscos.map((r) => POR_RISCO[r]).filter(Boolean);

  return (
    <div className="sr-campaign">
      <div className="sr-campaign-tools sr-no-print">
        <label className="sr-field">
          <span>Brasão ou logotipo (fica só neste navegador, não é enviado)</span>
          <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={(e) => lerBrasao(e.target.files?.[0])} />
        </label>
        {erroImg && <p className="sr-form-msg sr-form-erro">{erroImg}</p>}
        <label className="sr-field">
          <span>Título</span>
          <input type="text" value={titulo} maxLength={80} onChange={(e) => setTitulo(e.target.value)} />
        </label>
        <label className="sr-field">
          <span>Assinatura</span>
          <input type="text" value={assinatura} maxLength={80} onChange={(e) => setAssinatura(e.target.value)} />
        </label>
        <div className="sr-actions">
          <button type="button" className="sr-button" onClick={() => window.print()}>
            Imprimir ou salvar em PDF
          </button>
          {qrPng && (
            <a className="sr-button sr-button-ghost" href={qrPng} download="qr-kit-72-horas.png">
              Baixar só o QR code
            </a>
          )}
        </div>
      </div>

      <article className="sr-poster" aria-label="Prévia do cartaz">
        <header className="sr-poster-top">
          {brasao && (
            // eslint-disable-next-line @next/next/no-img-element -- imagem local do navegador (data URL), não passa pelo servidor
            <img src={brasao} alt="" className="sr-poster-brasao" />
          )}
          <div>
            <p className="sr-poster-orgao">{assinatura}</p>
            <p className="sr-poster-mun">{municipio}</p>
          </div>
        </header>
        <h2 className="sr-poster-title">{titulo}</h2>
        <p className="sr-poster-lead">
          Num desastre, a ajuda pode levar até 3 dias para chegar a todos. Deixe em casa um kit para esse tempo.
        </p>
        <div className="sr-poster-body">
          <ul className="sr-poster-list">
            {[...ESSENCIAIS, ...extras].map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <div className="sr-poster-qr">
            {qr ? (
              <div className="sr-poster-qr-img" role="img" aria-label={`QR code para ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
            ) : (
              <div className="sr-poster-qr-img" aria-hidden="true" />
            )}
            <p>
              <strong>Aponte a câmera</strong> para ver a lista completa, os abrigos e os alertas
            </p>
            <p className="sr-poster-url">{url.replace(/^https?:\/\//, "")}</p>
          </div>
        </div>
        {abrigos.length > 0 && (
          <section className="sr-poster-abrigos">
            <h3>Abrigos</h3>
            <ul>
              {abrigos.slice(0, 6).map((a) => (
                <li key={a.id}>
                  <strong>{a.nome}</strong>
                  {a.endereco ? ` · ${a.endereco}` : ""}
                </li>
              ))}
            </ul>
            {abrigos.length > 6 && <p>E mais {abrigos.length - 6} no QR code.</p>}
          </section>
        )}
        <p className="sr-poster-sms">
          Receba os alertas da Defesa Civil: mande o seu <strong>CEP</strong> por SMS para <strong>40199</strong>
        </p>
        <footer className="sr-poster-foot">
          <span>
            Defesa Civil <strong>199</strong>
          </span>
          <span>
            Bombeiros <strong>193</strong>
          </span>
          <span>
            SAMU <strong>192</strong>
          </span>
        </footer>
      </article>
    </div>
  );
}
