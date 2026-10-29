# Monitoramento da coleta

Se o worker parar numa madrugada de chuva, quem precisa saber primeiro é a equipe do Saracura, não o cliente.

## Como funciona

- **Batida do worker:** em produção, o `saracura-worker ciclo` grava em `worker_heartbeat` ao fim de cada execução
  (de 5 em 5 min, ver [hospedagem.md](hospedagem.md)); no desenvolvimento, o `loop` grava a cada 30 s.
- **`system_status()`** (migration 31) resume a saúde da coleta:
  - `worker_parado`: nenhuma batida há mais de 10 min (o processo caiu ou travou);
  - `coleta_atrasada`: nenhuma fonte de tempo real (intervalo de até 30 min) coletada com sucesso em 30 min;
  - `fonte_atrasada`: a coleta está viva, mas alguma fonte está atrasada (não dispara alarme);
  - `ok`.
- **`/status`**: página pública com o resumo.
- **`/api/status`**: JSON para monitor externo. Responde **200** com `ok: true` e **503** quando o worker parou ou a
  coleta atrasou (ou quando o banco não responde).

## Configurar o monitor externo (uma vez, 5 minutos)

Qualquer serviço que consulte uma URL e avise quando ela não responde 2xx serve. Sugestão gratuita: UptimeRobot.

1. Crie a conta e um monitor do tipo **HTTP(s)**.
2. URL: `https://<domínio do site>/api/status`.
3. Intervalo: **5 minutos**.
4. Alerta: e-mail e o aplicativo no celular (notificação push). Se quiser, SMS ou ligação, nos planos pagos.
5. Teste: pare o worker por 15 minutos e confira se o aviso chega.

O monitor também avisa se o site sair do ar, porque `/api/status` passa pelo mesmo servidor.

## Depois de um aviso

1. Abra `/status` para ver o motivo.
2. `worker_parado`: veja os logs do job `saracura-ciclo` no Cloud Run e se o agendamento não está pausado
   (ver [hospedagem.md](hospedagem.md)).
3. `coleta_atrasada` com o worker vivo: abra `/fontes`; se as fontes públicas estiverem fora, o painel já mostra a
   idade de cada dado e não há o que fazer além de acompanhar.
