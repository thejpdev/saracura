# Riscos de queda e plano de ação

O que pode deixar o site lento ou fora do ar, como perceber cedo e o que fazer. Medido em 04/11/2026 no projeto
Supabase `hpxfcrfmjwxyvsuyjazi` (instância Nano: 0,5 GB de RAM, CPU compartilhada, limite de 3 s por consulta de
visitante) e no Cloud Run de São Paulo. Revise depois de cada mudança grande de dado ou de plano.

## Como o site já se protege

- **Cache do Next** (`docs/cache.md`): cada leitura pública vai ao banco no máximo a cada 5 min. Se o banco falhar
  ou demorar, o site continua mostrando o último dado bom por até 6 h; o erro não é guardado no cache.
- **Cloudflare na frente**: robôs e visitas repetidas são atendidos pela borda. Em 24 h o banco recebeu ~2.300
  chamadas, todas do próprio servidor do site; nenhuma vem direto de robô.
- **Conta pesada fica no worker**: o worker (sem limite de 3 s) calcula o estado atual a cada rodada e o site só
  lê. Os números do Brasil passaram a seguir essa regra em 04/11 (migration 36).
- **Monitor externo** em `/api/status` (`docs/monitoramento.md`): avisa se o worker parar, a coleta atrasar, o banco
  não responder ou passar de 400 MB.

## Regra para código novo

1. Consulta pública tem de rodar em **menos de 300 ms** com o banco ocupado. Meça com
   `explain (analyze, buffers)` antes do PR; acima disso, o cálculo vai para o worker e a função pública só lê.
2. Coluna `char(7)` (código do IBGE) se compara com `char(7)`: parâmetro em texto (`%s::text`) desliga o índice e
   varre os 5.570 municípios. Foi o que deixava a gravação de estações em 5 s por rodada.
3. Gravação em lote só regrava a linha que mudou (`where ... is distinct from ...`): escrita custa cota de disco.
4. Toda migration nova é testada em `supabase/tests/10_smoke.sql`.

## Mapa de riscos

Probabilidade e impacto: **A** alto, **M** médio, **B** baixo.

| # | Risco | Prob. | Impacto | Como aparece | Estado |
|---|---|---|---|---|---|
| 1 | Consulta de visitante passa de 3 s e cai (500, código 57014) | M | M | logs do Supabase com `statement timeout`; página sem um bloco | Brasil corrigido (migration 36); demais abaixo de 300 ms na média |
| 2 | Worker e site disputam a CPU da Nano no mesmo minuto | A | M | picos de 500 a cada rodada; consultas lentas só às :00, :05, :10 | gravação de estações e setores corrigida (5 s → 45 ms); falta medir de novo |
| 3 | Memória: swap acima da RAM | A | M | *Observability → Memory*: swap > 100 % da RAM | aberto; a saída é a instância Micro (1 GB) |
| 4 | Cota de disco (Disk IO) esgota e o banco fica lento por horas | B | A | *Disk IO % consumed* sobe; "balance" cai (balance é o saldo que sobra) | hoje 99 % de saldo; gravações sem mudança já cortadas (migration 32) |
| 5 | Banco passa de 500 MB (limite do plano grátis) e para de aceitar escrita | B | A | `/api/status` responde `banco_cheio` acima de 400 MB | 299 MB; retenção apaga leitura bruta com mais de 8 dias |
| 6 | Primeira visita depois de um tempo parado demora (site escala a zero) | A | M | 3 a 8 s na primeira página; as seguintes são rápidas | aberto; ver ação 6 |
| 7 | Worker para ou trava | B | M | `/status` mostra `worker_parado`; monitor avisa | coberto pelo monitor; o site segue com o último dado |
| 8 | Fonte pública (CEMADEN, ANA, INMET) fora do ar | M | B | `/fontes` mostra a idade de cada dado | coberto; o site mostra a idade do dado |
| 9 | Pico de visitas (chuva forte em capital, notícia) | B | M | muitas instâncias no Cloud Run | cache aguenta; máximo de 4 instâncias limita o custo |
| 10 | Limite do Worker da Cloudflare (100 mil pedidos por dia no grátis) | B | A | erro 1027 da Cloudflare | acompanhar em *Workers & Pages → Metrics*; plano pago custa US$ 5 por mês |

## O que já foi feito, o que fazer agora e o que fica para depois

**Feito (04/11)**
- Números do Brasil calculados pelo worker (de até 3,4 s para 1,4 ms na leitura).
- Gravação de estações: o código do IBGE ia como texto e cada rodada varria os municípios 9 mil vezes (5 s, duas
  vezes por rodada). Com o tipo certo: 45 ms.
- Carga dos 17,8 mil setores: a busca do município usava `OR` e texto, ~29 ms por setor; agora cada passo usa
  índice (0,4 a 3 ms).

**Agora, quando houver cliente em negociação**
- **Instância Micro no Supabase** (1 GB de RAM). Resolve os riscos 2 e 3. Exige o plano Pro (US$ 25 por mês, já com
  US$ 10 de crédito de processamento, que cobre a Micro).
- **Site com uma instância sempre ligada** (`--min-instances 1` no `implantar.sh`). Resolve o risco 6, que é o mais
  visível para quem abre o site pela primeira vez. Custa cerca de US$ 10 por mês no Cloud Run (1 vCPU e 512 MB ociosos, preço de São Paulo).

**Depois, quando os números pedirem**
- `refresh_area_metrics` (6 s por rodada) e `refresh_station_latest` (4,6 s): as duas contas mais pesadas do worker.
  Medir de novo depois da Micro; se seguirem acima de 3 s, recalcular só os setores e estações que receberam
  leitura nova.
- `uf_overview` (estado): média de 130 ms, pico de 2,5 s sob disputa. Só vale guardar pronto se o pico continuar
  depois das correções acima: calcular os 27 estados a cada rodada custaria mais ao banco do que as visitas.

## Plano de ação rápido

Para cada aviso, a primeira coisa a olhar e o conserto imediato.

| Aviso | Primeiro olhar | Conserto imediato | Conserto de fundo |
|---|---|---|---|
| Monitor: `/api/status` fora | `/status`; Cloud Run → serviço `saracura-site` → Logs | se o site caiu: publicar de novo a última versão boa (Cloud Run → Revisões → mandar 100 % do tráfego para a anterior) | corrigir e publicar |
| `worker_parado` | Cloud Run → Jobs → `saracura-ciclo` → Execuções | Cloud Scheduler: ver se o agendamento está ativo; rodar o job à mão (*Executar*) | corrigir o erro do log e publicar o worker |
| 500 com `statement timeout` nos logs do Supabase | *Reports → Query performance*, ordenar por média | se for uma função pública: aumentar o cache dela no `data.ts` e publicar o site | levar a conta para o worker (como a migration 36) |
| *Disk IO % consumed* subindo | *Query performance*, ordenar por tempo total; procurar gravação repetida | pausar a carga pesada do dia (Cloud Scheduler → `saracura-cargas` → Pausar) | só regravar o que mudou |
| Swap acima da RAM e site lento | *Observability → Memory* e *CPU* | reiniciar o banco (*Settings → General → Restart*), uns 2 min fora | instância Micro |
| `banco_cheio` (acima de 400 MB) | *Database → Tables*, ordenar por tamanho | rodar `select private.aplicar_retencao();` no SQL Editor | rever a retenção ou passar para o Pro (8 GB) |
| Site lento só na primeira visita | Cloud Run → serviço → Métricas → latência | nada urgente: as visitas seguintes já vêm do cache | `--min-instances 1` |

Depois de qualquer incidente: registre aqui o que houve, a causa e o que mudou, para a próxima pessoa não começar do
zero.
