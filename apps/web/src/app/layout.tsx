import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Toaster } from "@/components/toast";
import "./globals.css";
import "./painel.css";

export const metadata: Metadata = {
  title: { default: "Saracura", template: "%s · Saracura" },
  description: "Copiloto de Defesa Civil: chuva, avisos e áreas de risco do município, em tempo real.",
  // endereço público usado nos links da imagem de compartilhamento (redes sociais e WhatsApp)
  metadataBase: process.env.SARACURA_SITE_URL ? new URL(process.env.SARACURA_SITE_URL) : undefined,
  openGraph: { siteName: "Saracura", locale: "pt_BR", type: "website" },
};

export const viewport: Viewport = {
  // a cor da barra do navegador acompanha --sr-bg (tokens.css); aqui precisa ser o valor literal
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f6f2" },
    { media: "(prefers-color-scheme: dark)", color: "#11150f" },
  ],
};

// Roda antes da pintura: aplica o menu do painel recolhido salvo, para ele não "pular" ao carregar (chave do NavToggle).
const NAV_SCRIPT = `try{if(localStorage.getItem("sr-nav")==="mini")document.documentElement.setAttribute("data-nav-mini","")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        <Script id="sr-nav" strategy="beforeInteractive">
          {NAV_SCRIPT}
        </Script>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
