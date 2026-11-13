import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { PwaRegistro } from "@/components/pwa";
import { Toaster } from "@/components/toast";
import "./globals.css";
import "./painel.css";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/site";

export const metadata: Metadata = {
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  // endereço público: base das URLs canônicas e da imagem de compartilhamento (redes sociais e WhatsApp)
  metadataBase: siteUrl(),
  openGraph: { siteName: SITE_NAME, locale: "pt_BR", type: "website" },
  twitter: { card: "summary_large_image" },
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
        <PwaRegistro />
      </body>
    </html>
  );
}
