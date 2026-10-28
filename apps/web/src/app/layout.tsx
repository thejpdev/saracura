import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/toast";
import "./globals.css";
import "./painel.css";

export const metadata: Metadata = {
  title: { default: "Saracura", template: "%s · Saracura" },
  description: "Copiloto de Defesa Civil: chuva, avisos e áreas de risco do município, em tempo real.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1215" },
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
