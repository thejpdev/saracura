import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ContactForm } from "@/components/contact-form";
import { CONTATO_EMAIL, parseAssunto } from "@/lib/contato";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "Fale com a gente",
  description:
    "Contrate o painel do Saracura para a Defesa Civil do seu município ou para acompanhar os ativos da sua empresa.",
  path: "/contato",
});

export default function ContatoPage(props: PageProps<"/contato">) {
  return (
    <main className="sr-page sr-contact-page">
      <header>
        <p className="sr-eyebrow">Contato</p>
        <h1>Fale com a gente</h1>
        <p className="sr-lead">
          Quer o painel completo na Defesa Civil do seu município ou para acompanhar os ativos da sua empresa? Conte um
          pouco sobre a sua operação. Respondemos por e-mail e marcamos uma demonstração com os seus dados.
        </p>
      </header>
      <div className="sr-contact-grid">
        <section className="sr-auth-card" aria-label="Formulário de contato">
          <Suspense fallback={<ContactForm />}>
            <Form searchParams={props.searchParams} />
          </Suspense>
        </section>
        <aside className="sr-contact-aside">
          <h2>O que acontece depois</h2>
          <ol>
            <li>Lemos a mensagem e respondemos no e-mail informado.</li>
            <li>Marcamos uma conversa e mostramos o painel com o seu município ou os seus endereços.</li>
            <li>Combinamos quem da equipe recebe acesso e os avisos.</li>
          </ol>
          <p className="sr-small sr-muted">
            Prefere e-mail? Escreva para <a href={`mailto:${CONTATO_EMAIL}`}>{CONTATO_EMAIL}</a>.
          </p>
          <p className="sr-small sr-muted">
            Antes, veja o que o painel faz: <Link href="/para-prefeituras">para prefeituras</Link> e{" "}
            <Link href="/para-empresas">para empresas</Link>. O Saracura não é canal de emergência: em risco, ligue 199
            (Defesa Civil).
          </p>
        </aside>
      </div>
    </main>
  );
}

async function Form({ searchParams }: Pick<PageProps<"/contato">, "searchParams">) {
  const { assunto } = await searchParams;
  return <ContactForm key={String(assunto)} assunto={assunto ? parseAssunto(assunto) : undefined} />;
}
