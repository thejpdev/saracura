import Link from "next/link";

export default function NotFound() {
  return (
    <main className="sr-page">
      <h1>Página não encontrada</h1>
      <p className="sr-muted">
        Confira o endereço. As páginas de município usam o nome e a UF, por exemplo <code>/petropolis-rj</code>.
      </p>
      <Link href="/">Voltar ao início</Link>
    </main>
  );
}
