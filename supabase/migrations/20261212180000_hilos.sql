-- Hilos entre el cliente y su gestor (decisión 23). Sustituyen a la aprobación de propuestas:
-- Faro lleva lo que el cliente quiere decir; el gestor lo ve, contesta y, si hay que hacer algo, lo tramita en el banco.
-- Faro nunca ejecuta. Cada paso queda en historial (MiFID II).

create table agent.hilos (
  id            uuid primary key default gen_random_uuid(),
  cliente_id    uuid not null references sec.clientes(id) on delete cascade,
  cartera_id    uuid references sec.carteras(id),
  tipo          text not null check (tipo in ('propuesta', 'consulta')),
  motivo        text not null,
  estado        text not null default 'nuevo' check (estado in ('nuevo', 'visto', 'respondido', 'confirmado')),
  propuesta     jsonb,                       -- operaciones, datos y cifras del motor al enviarla
  traza_id      uuid references agent.trazas(id),
  historial     jsonb not null default '[]', -- [{estado, quien, cuando}]
  creado        timestamptz not null default now(),
  actualizado   timestamptz not null default now()
);

create table agent.hilo_mensajes (
  id          uuid primary key default gen_random_uuid(),
  hilo_id     uuid not null references agent.hilos(id) on delete cascade,
  de          text not null check (de in ('cliente', 'gestor', 'faro')),
  quien       text not null,
  texto       text not null check (length(texto) between 1 and 1200),
  evidencia   jsonb,                          -- {fichero, filas} si lo confirma un extracto
  entregado   boolean not null default false, -- el chat del cliente ya lo ha enseñado
  cuando      timestamptz not null default now()
);

create index hilos_cliente on agent.hilos (cliente_id, actualizado desc);
create index hilo_mensajes_pendientes on agent.hilo_mensajes (hilo_id) where de = 'gestor' and not entregado;

alter table agent.hilos enable row level security;
alter table agent.hilo_mensajes enable row level security;
comment on table agent.hilos is 'Lo que el cliente comunica a su gestor a través de Faro. nuevo → visto → respondido → confirmado (lo confirma el extracto). Faro no ejecuta.';
