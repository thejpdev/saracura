/**
 * Faixas invisíveis sobre um gráfico, uma por ponto, que mostram o valor ao passar o mouse (ou tocar). Só CSS
 * (atributo data-tip, ver .sr-tip em painel.css): funciona em componente de servidor, sem JavaScript. Os mesmos
 * números estão na tabela "Ver os números", então as faixas ficam fora da leitura de tela.
 */
export function ChartHits({ tips }: { tips: string[] }) {
  const n = tips.length;
  return (
    <div className="sr-chart-hits" aria-hidden="true">
      {tips.map((t, i) => (
        <span
          key={i}
          data-tip={t}
          className={i < n * 0.15 ? "sr-tip sr-tip-start" : i >= n * 0.85 ? "sr-tip sr-tip-end" : "sr-tip"}
        />
      ))}
    </div>
  );
}
