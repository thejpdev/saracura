-- Saracura · histórico de desastres por município (Atlas Digital de Desastres no Brasil, MIDR)
--
-- O Atlas reúne os registros de desastre de 1991 em diante (os mais recentes vêm do S2iD), com danos humanos,
-- moradias atingidas e prejuízos. É público e atualizado uma vez por ano; o worker recarrega o arquivo nacional
-- a cada 30 dias ("python -m saracura_worker desastres" força agora).
--
-- Para quê: mostrar ao comprador e à equipe "o que já aconteceu aqui" (quantas vezes, em que meses, quem foi
-- atingido), que é o argumento mais forte para o plano de contingência e para o pedido de reconhecimento.

create table if not exists disasters (
  protocolo            text primary key,             -- Protocolo_S2iD
  ibge_code            char(7) not null references municipalities (ibge_code) on delete cascade,
  data_evento          date not null,
  cobrade              text,
  tipologia            text,                          -- "Inundações", "Movimento de Massa", "Estiagem e Seca"...
  grupo                text,                          -- Hidrológico, Geológico, Meteorológico, Climatológico...
  status               text,                          -- Registro, Reconhecido...
  mortos               int not null default 0,
  feridos              int not null default 0,
  desabrigados         int not null default 0,
  desalojados          int not null default 0,
  desaparecidos        int not null default 0,
  afetados             int not null default 0,        -- total de danos humanos diretos
  moradias_danificadas int not null default 0,
  moradias_destruidas  int not null default 0,
  danos_materiais      numeric(16, 2) not null default 0,  -- R$
  prejuizos            numeric(16, 2) not null default 0,  -- R$, público e privado
  atualizado_em        timestamptz not null default now()
);
create index if not exists disasters_mun_idx on disasters (ibge_code, data_evento desc);

alter table disasters enable row level security;
drop policy if exists read_all on disasters;
create policy read_all on disasters for select using (true);
grant select on disasters to anon, authenticated;

-- Tipos ligados a excesso de chuva (para os meses de mais risco)
create or replace function private.tipo_chuva(p_tipologia text)
returns boolean language sql immutable as $$
  select p_tipologia in ('Enxurradas', 'Chuvas Intensas', 'Inundações', 'Alagamentos', 'Movimento de Massa')
$$;

-- Resumo do histórico de um município para a página pública e o painel
create or replace function municipality_disasters(p_ibge char(7))
returns jsonb language sql stable security definer set search_path = public as $$
  with d as (select * from disasters where ibge_code = p_ibge)
  select case when not exists (select 1 from d) then
    jsonb_build_object('total', 0, 'atualizado_em', (select max(atualizado_em) from disasters))
  else jsonb_build_object(
    'total', (select count(*) from d),
    'desde', (select extract(year from min(data_evento))::int from d),
    'ate', (select extract(year from max(data_evento))::int from d),
    'reconhecidos', (select count(*) from d where status ilike 'reconhecid%'),
    'mortos', (select sum(mortos) from d),
    'desabrigados', (select sum(desabrigados) from d),
    'desalojados', (select sum(desalojados) from d),
    'afetados', (select sum(afetados) from d),
    'moradias', (select sum(moradias_danificadas + moradias_destruidas) from d),
    'prejuizos', (select sum(prejuizos + danos_materiais) from d),
    'por_tipo', (select jsonb_agg(jsonb_build_object('tipo', tipo, 'n', n, 'mortos', mortos) order by n desc, tipo)
                 from (select coalesce(tipologia, 'Outro') as tipo, count(*) as n, sum(mortos) as mortos
                       from d group by 1) t),
    'por_mes', (select jsonb_agg(coalesce(n, 0) order by m)
                from generate_series(1, 12) m
                left join (select extract(month from data_evento)::int as mes, count(*) as n
                           from d where private.tipo_chuva(tipologia) group by 1) x on x.mes = m),
    'por_ano', (select jsonb_agg(jsonb_build_object('ano', ano, 'n', n) order by ano)
                from (select extract(year from data_evento)::int as ano, count(*) as n from d group by 1) a),
    'eventos', (select jsonb_agg(jsonb_build_object(
                   'protocolo', protocolo, 'data', data_evento, 'tipo', tipologia, 'grupo', grupo, 'status', status,
                   'mortos', mortos, 'desabrigados', desabrigados, 'desalojados', desalojados, 'afetados', afetados,
                   'moradias', moradias_danificadas + moradias_destruidas, 'prejuizos', prejuizos + danos_materiais)
                 order by data_evento desc)
                from d),
    'atualizado_em', (select max(atualizado_em) from disasters)
  ) end
$$;

revoke execute on function private.tipo_chuva(text) from public, anon, authenticated;
grant execute on function municipality_disasters(char) to anon, authenticated;
