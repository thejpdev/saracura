import { SiteHeader } from "@/components/site-header";

/** Páginas públicas: cabeçalho do site. O painel (/painel) tem o próprio layout. */
export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
