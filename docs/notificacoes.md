# App instalável e notificações no aparelho

Tudo gratuito: Web Push é o padrão aberto dos navegadores e a entrega (Google, Mozilla, Apple, Microsoft) não cobra.
Nenhum job novo no Google: quem envia é o `ciclo` do worker, que já roda a cada 5 min.

## Partes

| Onde | O quê |
|---|---|
| `apps/web/public/sw.js` | service worker: cache só de arquivos fixos, tela `/offline`, kits 72 h abertos, push e clique na notificação |
| `apps/web/src/app/manifest.ts` | manifesto do app (ícones da marca, ícone `maskable` para Android, atalhos) |
| `apps/web/src/components/pwa.tsx` | registro do service worker e convite discreto para instalar (2ª visita, some por 30 dias) |
| `apps/web/src/components/receber-alertas.tsx` + `api/alertas` | botão do município (cidadão, sem login) |
| `apps/web/src/app/painel/notificacoes/` | tela do painel: tipos, nível mínimo, aparelhos, moradores inscritos |
| `supabase/migrations/…39_alertas_push.sql` | tabelas `push_cidadao` e `push_equipe` (RLS fechado, só funções), dedup e retenção |
| `apps/worker/saracura_worker/push.py` | cifra (RFC 8291), assinatura VAPID (RFC 8292) e envio |

## Regras

- **Dado de risco nunca vem do cache do aparelho.** Navegação vai sempre para a rede (que já passa pela Cloudflare
  e pelo cache do Next); o service worker não reprocessa nada nem consulta o banco. Sem rede: kit guardado daquele
  município ou `/offline`. Painel, login e API nunca passam pelo fallback.
- **Cidadão:** só subida para alerta ou alerta máximo, com o nível da página pública. O mesmo nível (ou menor) não
  repete em 6 h. Até 10 municípios por aparelho. Só o endereço de entrega e as chaves públicas do navegador.
- **Equipe:** a partir de `org_events` (cursor em `private.push_cursor`). Tipos: `nivel`, `rio`, `ocorrencia`,
  `normal`, mais o nível mínimo. Mais de 3 avisos para o mesmo aparelho na mesma rodada viram um resumo. Evento com
  mais de 2 h não sai. Quem sai do cliente perde os aparelhos na retenção.
- **Limpeza:** 404/410 do serviço de entrega apaga na hora; 3 falhas seguidas, na retenção de hora em hora.
- **Custo no banco:** o site só grava quando a pessoa ativa ou cancela; abrir a página não consulta nada (o estado
  do botão fica no `localStorage`). O painel lê a contagem de inscritos no início e na tela de notificações.

## Chaves (VAPID)

`npm run vapid` mostra o par. `VAPID_PUBLIC_KEY` vai para o site e o worker; `VAPID_PRIVATE_KEY` só para o worker.
Sem as chaves, o botão avisa que as notificações não estão ligadas e o worker não envia. Trocar o par invalida as
inscrições existentes (as pessoas precisam ativar de novo); o navegador refaz sozinho ao tocar no botão.

## Mudou o service worker?

Suba `VERSAO` em `sw.js`: o navegador instala a versão nova e apaga o cache antigo. O `sw.js` sai com
`Cache-Control: no-store` (next.config.ts) e a borda da Cloudflare não o guarda.
