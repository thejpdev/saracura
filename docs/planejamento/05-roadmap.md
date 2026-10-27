# 05 · Roadmap: daqui até o piloto

**Meta:** em ~9 semanas, um piloto rodando com dados reais de um município, uma carta de interesse de uma Defesa Civil e material pronto para Centelha / Tecnova / FAP.

## Semana 0 · Decisões e validação (sem código de produto)

- [ ] Fechar o nome: registro.br + INPI classes 9 e 42 (checklist em `01-nome-e-marca.md`). Registrar o domínio.
- [ ] **Escolher o município piloto.** Critérios: tem setorização do SGB recente, tem estações do CEMADEN, tem histórico de desastre e fica perto de você (para visitar a Defesa Civil).
- [ ] **Conversar com 3 Defesas Civis** (30 min cada). Perguntas: como acompanham a chuva hoje? Quanto tempo leva a papelada do S2iD? O plano de contingência está em PDF ou em uso? Quem decide a compra?
- [ ] Pedir acessos: token do CEMADEN PED, credencial da ANA HidroWebService, confirmar token do INMET para dados horários.

## Semana 1 · Saúde das fontes

- [ ] Script Python simples que coleta todas as fontes a cada 15 min por **7 dias** e registra: funcionou?, latência, atraso do dado, nº de registros.
- [ ] Resultado: um relatório "saúde das fontes" (vira o primeiro adaptador do sistema e é argumento de venda: "monitoramos a confiabilidade dos dados públicos").

## Semanas 2–3 · Fundação

- [ ] Criar `sistema/saracura/` (monorepo: `apps/web`, `apps/worker`, `packages/core`, `packages/ui`, `supabase/`).
- [ ] Supabase na região São Paulo; migrations do modelo de dados; RLS por organização.
- [ ] Carga inicial: municípios IBGE, setores SGB, escolas e saúde do município piloto.
- [ ] Adaptadores CEMADEN, INMET (avisos + estações), ANA, rodando no agendador.
- [ ] `area_state_now` sendo recalculado a cada rodada.

## Semanas 4–5 · Sala de situação

- [ ] Design system mínimo (tokens, níveis de risco, `FreshnessTag`, `RiskLevelBadge`).
- [ ] Tela da sala de situação com mapa, "o que mudou" e frescor das fontes.
- [ ] Detalhe da área de risco com exposição (pessoas, escolas, saúde).
- [ ] Login e convite de usuários.

## Semana 6 · Do dado à ação

- [ ] Motor de regras com limiares configuráveis por município.
- [ ] Ocorrências: abrir, escalar, encerrar; checklist digital do plano de contingência.
- [ ] Notificação por e-mail e WhatsApp; registro de auditoria.

## Semana 7 · Copiloto e relatórios

- [ ] Copiloto IA com ferramentas SQL: resumo da situação, "quem está exposto em X", rascunho de boletim.
- [ ] Relatório pós-evento em PDF e pacote de documentos para o S2iD.

## Semana 8 · Piloto e venda

- [ ] Rodar em paralelo à rotina da Defesa Civil piloto por 2–4 semanas (sem substituir nada).
- [ ] Demo de 10 minutos com dados reais. Vídeo de 2 minutos.
- [ ] Carta de interesse / acordo de cooperação. Submissão aos editais abertos.

## Depois do MVP (por ordem de valor)

1. PWA de campo offline com fotos e vistoria.
2. Módulo empresas: importar ativos, alertas por ativo, relatório de risco físico.
3. Painel público do cidadão por bairro.
4. Previsão de impacto: modelo treinado com histórico (Atlas de Desastres, S2iD, chuva) para estimar probabilidade de ocorrência por área.
5. Consórcios intermunicipais (um contrato, vários municípios).

## Riscos, ditos com franqueza

| Risco | Tamanho | Como mitigar |
|---|---|---|
| Venda para governo é lenta (meses), com licitação | Alto | Começar por dispensa de licitação (limite em torno de R$ 60 mil/ano, atualizado anualmente pela Lei 14.133), pelo **CPSI** do Marco Legal das Startups, por consórcios e por editais de inovação. Em paralelo, vender para empresas, que decidem mais rápido. |
| Já existem soluções locais (ex.: Sigra ABC, feito pela USP para o Consórcio do Grande ABC; "Alerta Já" em Jaboatão) | Médio | Não competir em "mapa de chuva". Competir em **plano → ação → documentação** e em custo baixo para municípios pequenos e médios, que não têm laboratório nem equipe de TI. |
| Fonte pública muda ou cai | Médio | Adaptadores com fallback, monitor de saúde, último dado com selo de frescor. |
| Responsabilidade se um alerta falhar | Médio | Produto de apoio à decisão, regra sempre explicada, contrato com cláusula clara, nunca se apresentar como alerta oficial. |
| Dev solo: escopo cresce demais | Alto | O MVP é **um município, cinco telas, três fontes em tempo real**. Todo o resto vai para "depois". |

## Decisões que são suas

1. Qual município piloto (posso levantar candidatos com setorização SGB recente e boa cobertura do CEMADEN).
2. Começar por governo, por empresa, ou pelos dois com o mesmo produto (minha recomendação: governo como vitrine e empresas como receita mais rápida).
