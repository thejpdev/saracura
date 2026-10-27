export function NotConfigured() {
  return (
    <div className="sr-empty" role="status">
      <strong>Banco não configurado.</strong> Defina <code>SUPABASE_URL</code> e <code>SUPABASE_ANON_KEY</code> no
      ambiente para o painel ler os dados.
    </div>
  );
}
