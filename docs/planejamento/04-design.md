# 04 · Direção de design para governo e empresas

## Para quem desenhamos

| Persona | Momento | O que precisa ver em 5 segundos |
|---|---|---|
| **Coordenador(a) de Defesa Civil** | Sala de situação, madrugada de chuva, sob pressão | O que mudou desde a última olhada, quais áreas estão em alerta, o que falta fazer no plano. |
| **Técnico(a) de campo** | Celular, sinal ruim, na rua | Minha tarefa, o endereço, botão de "feito" com foto. |
| **Prefeito(a) / secretário(a)** | Reunião, imprensa | Três números: pessoas expostas, áreas em alerta, ações em andamento. E um boletim para compartilhar. |
| **Gestor(a) de risco em empresa** | Rotina e evento | Quais ativos (fábricas, rotas, lojas) estão expostos e por quanto tempo. |
| **Banca de edital / comprador público** | Demo de 10 minutos | Dados reais do *município dela* funcionando. Seriedade, não "startup fofa". |

## Princípios

1. **Calma sob pressão.** A interface é o oposto do pânico: fundo neutro, pouca cor, hierarquia clara. A cor só aparece quando algo exige atenção.
2. **Cor é informação, nunca decoração.** Vermelho, laranja e amarelo são **exclusivos dos níveis de risco**. A marca usa verde-petróleo e neutros.
3. **Todo número tem fonte e hora.** "38 mm em 24 h · CEMADEN · há 6 min". É isso que dá confiança a um técnico e protege o gestor juridicamente.
4. **Ação antes de dado.** A tela principal responde "o que eu faço agora?", e o mapa serve a essa pergunta, não o contrário.
5. **Funciona no pior caso.** Celular antigo, 3G, luz do sol, tela de TV na sala de situação. Contraste alto, alvos grandes, PWA com modo offline.
6. **Fala a língua da Defesa Civil.** Termos oficiais (COBRADE, "plano de contingência", "setor de risco", "cota de alerta"), não jargão de tecnologia.

## Linguagem visual

**Níveis de risco** (alinhados à escala que a Defesa Civil já usa e aos avisos do INMET, para não ensinar nada novo):

| Nível | Cor | Ícone + texto (nunca só cor) |
|---|---|---|
| Normal / Observação | cinza-azulado | ● Normal |
| Atenção | amarelo âmbar | ▲ Atenção |
| Alerta | laranja | ◆ Alerta |
| Alerta máximo | vermelho | ■ Alerta máximo |

Cada nível tem **forma + palavra + cor**, para daltônicos e para impressão em preto e branco.

**Tipografia:** uma sans-serif neutra e muito legível (Inter ou IBM Plex Sans), com **números tabulares** para tabelas e contadores não "dançarem" quando atualizam. Como referência de credibilidade, vale olhar o **Padrão Digital de Governo (gov.br Design System)**: não precisamos copiar, mas seguir suas regras de acessibilidade (WCAG AA) ajuda a passar em exigências de editais.

**Temas:** escuro como padrão na sala de situação (telas grandes, uso noturno) e claro para relatórios, impressão e uso de escritório. Os dois desenhados desde o início.

**Mapa:** base cartográfica discreta (cinza), camadas de risco por cima, no máximo 3 camadas ligadas por padrão. Legenda sempre visível.

**Tom de texto:** frases curtas, verbo no início ("Acione o abrigo da Escola X"), sem exclamações, sem emojis.

## Telas do MVP

1. **Sala de situação** (tela principal): faixa de status do município no topo; à esquerda, a lista "o que mudou" em ordem de urgência; no centro, o mapa; à direita, o checklist do plano com responsáveis. Frescor de cada fonte no rodapé.
2. **Área de risco:** histórico de chuva × limiar (gráfico simples), pessoas e equipamentos expostos, fotos de vistoria, ocorrências passadas.
3. **Ocorrência:** linha do tempo do evento (alerta → ações → encerramento), quem fez o quê e quando. É a base do relatório.
4. **Boletim e relatório:** gerado pelo copiloto, revisado pelo humano, exportado em PDF com brasão da prefeitura.
5. **Visão do gestor:** uma tela, três números grandes, um botão "compartilhar boletim".
6. **Campo (PWA):** lista de tarefas, mapa até o local, foto, "feito". Funciona sem sinal e sincroniza depois.

## O que atrai cada público

- **Governo:** a demo com o **mapa do município dele** e as áreas de risco do SGB já carregadas, mais o relatório pronto para o S2iD. Prova de economia de horas na papelada pós-desastre.
- **Empresas:** a mesma base, com a camada "meus ativos" (importar planilha de endereços) e alertas por ativo. Linguagem de continuidade de negócio e ESG (risco climático físico).
- **Editais:** inovação clara (IA que transforma dado público em ação), impacto social mensurável (pessoas protegidas, tempo de resposta) e uso de dados abertos.

## Entregáveis de design (antes de codar as telas)

1. Guia de marca de 1 página (logo, cores, tipografia).
2. Tokens de design (cores, espaçamentos, níveis de risco) no `packages/ui`.
3. Protótipo navegável das telas 1, 3 e 5, com dados reais de um município.
