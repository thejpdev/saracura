# 02 · Fontes de dados: temos acesso? Está atualizado?

**Resposta curta:** sim para o essencial. Chuva, nível de rio e avisos meteorológicos chegam com atraso de minutos, sem custo e, em boa parte, sem cadastro. As áreas de risco do SGB estão acessíveis num serviço geográfico padrão. As lacunas reais são outras: alguns endpoints não são documentados, a setorização de risco de muitos municípios é antiga, e **não existe API para o S2iD** (o sistema federal de reconhecimento de desastre).

Testes feitos em **27/10/2026**. Observação honesta: o ambiente onde trabalho bloqueia parte da internet, então testei por uma ferramenta de leitura de páginas. O que aparece como "não testado" deve ser validado na Semana 1 com o script de saúde das fontes (ver `05-roadmap.md`).

## Resultado dos testes

| Fonte | Endpoint testado | Status | Atualização observada | Observações |
|---|---|---|---|---|
| **CEMADEN** pluviômetros | `resources.cemaden.gov.br/graficos/interativo/getJson2.php?uf=SP` | ✅ Funciona, sem token | Dado de hoje (27/10), ~225 estações só em SP | Traz acumulados de 1h a 96h prontos e o código IBGE do município. **Risco:** é o endpoint que alimenta o mapa interativo, não é documentado e pode mudar sem aviso. Horário sem fuso explícito: normalizar e validar. |
| **CEMADEN** PED (API oficial) | `sws.cemaden.gov.br/PED/api/` | ✅ Documentação no ar (Swagger/WADL) | não testado | Endpoints de dados recentes, históricos, acumulados e cadastro de estações. Provavelmente exige cadastro/token: **pedir acesso já na Semana 1**. É a fonte que deve ir para produção. |
| **INMET** avisos meteorológicos | `apiprevmet3.inmet.gov.br/avisos/ativos` | ✅ Funciona, sem token | Avisos do dia | **Ouro:** cada aviso traz polígono GeoJSON, lista de municípios com código IBGE e identificador no padrão CAP (`urn:oid:2.49.0.0.76...`). Permite cruzar aviso × área de risco direto no PostGIS. |
| **INMET** estações automáticas | `apitempo.inmet.gov.br/estacoes/T` | ✅ Cadastro funciona, sem token | — | Lista com situação (Operante/Pane), lat/long. O endpoint de **dados horários** não foi testado; houve relatos de exigência de token. Confirmar. |
| **ANA** telemetria | `telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos` | ✅ Funciona, sem token | Último dado 26/10 23:45, leituras a cada 15 min | Nível, chuva e vazão. É um serviço SOAP/XML antigo, mas estável. A API nova (HidroWebService) exige credencial: pedir. |
| **SGB** (antigo CPRM) áreas de risco | WFS `geoservicos.sgb.gov.br/geoserver` camada `gestao-territorial:risco_geologico` | ✅ Funciona, GeoJSON | **17.838 setores** de risco no país | Cada setor tem grau de risco, nº de pessoas, nº de domicílios, nº de edificações, tipologia, código COBRADE e **data da setorização** (ex.: Tramandaí/RS, 2024). Também há camadas de suscetibilidade a inundação, enxurrada e movimento de massa. **Lacuna:** muitos municípios têm setorização de 2012 a 2018 ou nenhuma. |
| **IBGE** localidades, malhas, Censo 2022 | `servicodados.ibge.gov.br/api/...` | ⚠️ Não testado daqui | Estático (Censo 2022) | API pública muito estável e conhecida. Dados de população e malhas mudam raramente: entram como carga inicial, não como integração em tempo real. |
| **Open-Meteo** (previsão por coordenada) | `api.open-meteo.com/v1/forecast` | ⚠️ Não testado daqui | — | Bom para previsão de chuva por ponto. **Uso comercial exige plano pago.** Alternativa: previsão do próprio INMET/CPTEC. |
| **S2iD** (reconhecimento federal) | — | ❌ Sem API | — | Não dá para enviar automaticamente. O produto **gera os documentos e o pacote pronto** para o técnico enviar à mão. Isso continua sendo um grande valor. |

**Fontes complementares (fase 2, não testadas):** Censo Escolar/INEP (escolas com coordenadas), CNES/DataSUS (unidades de saúde), OpenStreetMap (vias, pontes, abrigos), radares meteorológicos (CEMADEN/REDEMET), Atlas Digital de Desastres (histórico para modelos preditivos).

## O que isso significa para o produto

1. **Camada de adaptadores obrigatória.** Cada fonte vira um adaptador com contrato fixo e fallback (ex.: CEMADEN PED → se cair, endpoint do mapa). O resto do sistema nunca fala direto com o governo.
2. **"Frescor" é informação de primeira classe.** Toda leitura mostra a fonte e "há X min". Se uma fonte para, o painel avisa em vez de mostrar dado velho como se fosse atual.
3. **A Defesa Civil precisa poder editar as áreas de risco.** Como a setorização do SGB pode estar velha ou faltando, o sistema importa o SGB como base e deixa a equipe desenhar e corrigir áreas. Isso vira diferencial e prende o cliente.
4. **Pedidos de acesso a fazer já:** token do CEMADEN PED, credencial da ANA HidroWebService, confirmar o token do INMET para dados horários.
5. **Previsão de impacto não vem pronta.** Os dados dão "quanto choveu" e "onde é perigoso"; a regra "quanto de chuva derruba qual encosta" é nossa. No MVP, isso começa com limiares configuráveis (ex.: 80 mm em 72 h em área de risco alto) e evolui para modelo com o histórico.
