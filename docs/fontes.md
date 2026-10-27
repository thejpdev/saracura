# Fontes de dados: como cadastrar e editar

Cada fonte é uma linha em `data_sources`. O worker lê essa tabela a cada 30 segundos, então
qualquer mudança vale na próxima coleta, sem deploy.

## Campos

| Campo | Para que serve |
|---|---|
| `slug` | Identificador único (`inmet-avisos`) |
| `kind` | Formato: `rest_json`, `wfs`, `soap_xml` (novos formatos = novo conector) |
| `target` | Onde grava: `observations`, `external_alerts`, `risk_areas` |
| `endpoint` | URL com placeholders (abaixo) |
| `params` | `iterate`, `window_hours`, `date_format`, `tz`, `page_size`, `max_age_hours` |
| `auth` | `{"type": "none"}` ou `{"type": "bearer", "secret_ref": "NOME_DA_VARIAVEL"}`. O banco recusa guardar o segredo em si. |
| `mapping` | Como ler a resposta (abaixo) |
| `interval_seconds` | De quanto em quanto tempo coletar |
| `fallback_of` | Esta fonte é reserva de outra: só roda quando a principal falha ou atrasa |
| `owner_org_id` | Vazio = pública. Preenchido = fonte privada de um cliente (ex.: pluviômetros da prefeitura) |

## Placeholders no endpoint

- `{qualquer_nome}`: um valor de `params.iterate.qualquer_nome`; gera uma requisição por valor.
- `{window_start}` / `{window_end}`: janela de `params.window_hours` até agora, no formato `params.date_format` e no fuso `params.tz`.
- `{start_index}` / `{page_size}`: paginação (quando `params.page_size` existe).

## Mapping por alvo

**observations**
```json
{
  "records": "$",
  "station":   {"codigo": "idestacao", "nome": "nomeestacao", "ibge_code": "codibge", "lat": "lat", "lon": "lon"},
  "timestamp": {"fields": ["data", "hora"], "formats": ["%d/%m/%Y %H:%M"], "tz": "America/Sao_Paulo"},
  "values":    {"chuva_acum_1h": "acc1hr", "nivel_cm": "Nivel"},
  "null_tokens": ["-", ""]
}
```
Variáveis aceitas: tabela `variables` (chuva_mm, chuva_acum_1h … 96h, nivel_cm, vazao_m3s).

**external_alerts**: `id`, `inicio`, `fim`, `geometry`, `ibge_codes` (`{"field": ..., "split": ","}`),
`severidade` (`{"field": ..., "map": {"Perigo": "alerta"}, "default": "atencao"}`), `evento`, `descricao`.

**risk_areas**: `id`, `grau` (com `map` para baixo/medio/alto/muito_alto), `municipio` + `uf` ou `ibge_code`,
`pessoas`, `domicilios`, `edificacoes`, `data_referencia`, `tipologia`, `cobrade` (lista de campos), `descricao`.

Caminhos aninhados usam ponto: `dados.estacao.codigo`. `records` aceita lista: `["hoje", "futuro"]`.
Comparações de `map` ignoram acento e maiúsculas.

## Fluxo para mudar uma fonte

1. Editar a linha (tela de admin, ou SQL).
2. `saracura-worker preview --source <slug>`: busca, interpreta e mostra amostra e rejeições, sem gravar.
3. Se a amostra estiver certa, nada mais a fazer: a próxima coleta já usa a configuração nova.

## Qualidade e saúde

- Registro rejeitado nunca derruba a coleta: vai para a contagem `rejected` de `source_runs` com o motivo.
- Rejeitamos: data no futuro (quase sempre fuso errado), dado mais velho que `max_age_hours`,
  chuva negativa e valores acima de limites físicos.
- A view `source_health` classifica cada fonte como `ok`, `atrasada` (sem sucesso há 3 intervalos),
  `sem_dados` ou `desativada`. É ela que alimenta o selo de frescor no painel.
