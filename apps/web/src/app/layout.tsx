import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/toast";
import "./globals.css";
import "./painel.css";

export const metadata: Metadata = {
  title: { default: "Saracura", template: "%s · Saracura" },
  description: "Copiloto de Defesa Civil: chuva, avisos e áreas de risco do município, em tempo real.",
};

export const viewport: Viewport = {
  // a cor da barra do navegador acompanha --sr-bg (tokens.css); aqui precisa ser o valor literal
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1120" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
