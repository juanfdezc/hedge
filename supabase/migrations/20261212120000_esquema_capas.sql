-- Faro · esquema por capas
--   bronze: lo que llega, tal cual (fichero + filas o páginas), con su hash.
--   silver: lo mismo, tipado, validado y con la fila de origen.
--   ref:    datos de referencia del banco (productos, comités, cartera modelo, tramos).
--   sec:    clientes y carteras, con el tipo de servicio de cada una.
--   gold:   resultados del motor (instantáneas), nunca escritos por el modelo.
--   agent:  trazas y propuestas del agente.
-- Todas las tablas tienen RLS activado y sin políticas: solo el servidor (service_role) lee y escribe.

create schema if not exists bronze;
create schema if not exists silver;
create schema if not exists ref;
create schema if not exists sec;
create schema if not exists gold;
create schema if not exists agent;

-- bronze ---------------------------------------------------------------
create table bronze.ficheros (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  tipo        text not null check (tipo in ('xlsx', 'pdf', 'csv')),
  categoria   text not null check (categoria in ('movimientos', 'informe_cliente', 'estrategia')),
  sha256      text not null unique,
  bytes       integer not null,
  origen      text not null,             -- quién o qué lo trajo (p. ej. 'reto_gptadvisor')
  ruta_storage text,                     -- copia original en Supabase Storage, cuando se suba
  recibido_en timestamptz not null default now()
);

create table bronze.filas_excel (
  fichero_id uuid not null references bronze.ficheros(id) on delete cascade,
  hoja       text not null,
  fila       integer not null,
  datos      jsonb not null,             -- la fila tal cual, columna -> valor
  primary key (fichero_id, hoja, fila)
);

create table bronze.paginas_pdf (
  fichero_id uuid not null references bronze.ficheros(id) on delete cascade,
  pagina     integer not null,
  texto      text not null,
  primary key (fichero_id, pagina)
);

-- ref ------------------------------------------------------------------
create table ref.productos (
  isin   text primary key check (isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  nombre text not null,
  tipo   text not null check (tipo in ('fondo', 'etf', 'etc')),
  cotiza boolean not null,                -- decide el plazo de la regla de recompra (LIRPF 33.5 f/g)
  clase  text not null check (clase in ('renta_variable', 'renta_fija', 'oro', 'alternativos', 'liquidez'))
);

create table ref.comites (
  id         uuid primary key default gen_random_uuid(),
  fecha      date not null unique,
  titulo     text not null,
  fichero_id uuid references bronze.ficheros(id)
);

create table ref.cartera_modelo (
  comite_id uuid not null references ref.comites(id) on delete cascade,
  perfil    text not null check (perfil in ('conservador', 'moderado', 'equilibrado', 'dinamico', 'agresivo')),
  clase     text not null check (clase in ('liquidez', 'renta_fija', 'renta_variable', 'alternativos', 'oro')),
  peso      numeric(5,2) not null check (peso between 0 and 100),
  pagina    integer not null,             -- página del documento del comité
  primary key (comite_id, perfil, clase)
);

create table ref.tramos_ahorro (
  desde_ejercicio integer not null,
  orden           integer not null,
  hasta           numeric(14,2),          -- null = sin límite
  tipo            numeric(5,4) not null,
  norma           text not null,
  primary key (desde_ejercicio, orden)
);

-- sec ------------------------------------------------------------------
create table sec.clientes (
  id            uuid primary key default gen_random_uuid(),
  alias         text not null unique,
  nombre        text not null,
  entidad       text not null,
  perfil_riesgo text not null check (perfil_riesgo in ('conservador', 'moderado', 'equilibrado', 'dinamico', 'agresivo')),
  perfil_escala text,                     -- p. ej. '3/7' si el banco lo da así
  gestor        text
);

create table sec.carteras (
  id                uuid primary key default gen_random_uuid(),
  cliente_id        uuid not null references sec.clientes(id) on delete cascade,
  nombre            text not null,
  servicio          text not null check (servicio in ('asesorada', 'no_asesorada', 'discrecional')),
  servicio_supuesto boolean not null default false,  -- true si el dato no viene del banco
  divisa            text not null default 'EUR',
  fichero_id        uuid references bronze.ficheros(id),
  unique (cliente_id, nombre)
);

-- silver ---------------------------------------------------------------
create table silver.movimientos (
  cartera_id      uuid not null references sec.carteras(id) on delete cascade,
  fichero_id      uuid not null references bronze.ficheros(id),
  fila            integer not null,
  fecha           date not null,
  tipo            text not null check (tipo in ('Ingreso', 'Retirada', 'Compra', 'Venta', 'Traspaso salida', 'Traspaso entrada')),
  isin            text references ref.productos(isin),
  producto        text not null,
  participaciones numeric(20,6),
  precio          numeric(20,6),
  importe         numeric(14,2) not null,
  comision        numeric(14,2) not null default 0,
  retencion       numeric(14,2) not null default 0,
  primary key (fichero_id, fila),
  check ((tipo in ('Ingreso', 'Retirada')) = (isin is null))
);
create index on silver.movimientos (cartera_id, fecha);

-- Valores que da un informe del banco sin el detalle de movimientos (cliente del PDF).
create table silver.valoraciones (
  cartera_id    uuid not null references sec.carteras(id) on delete cascade,
  fecha         date not null,
  valor         numeric(16,2) not null,
  rent_anio_pct numeric(7,2),
  fichero_id    uuid not null references bronze.ficheros(id),
  pagina        integer not null,
  primary key (cartera_id, fecha)
);

-- gold -----------------------------------------------------------------
create table gold.instantaneas (
  cartera_id    uuid not null references sec.carteras(id) on delete cascade,
  calculado_en  timestamptz not null default now(),
  version_motor text not null,
  tipo          text not null check (tipo in ('valoracion', 'lotes', 'fiscal')),
  datos         jsonb not null,           -- salida del motor, con las filas y normas de cada cifra
  primary key (cartera_id, tipo, calculado_en)
);

-- agent ----------------------------------------------------------------
create table agent.trazas (
  id          uuid primary key default gen_random_uuid(),
  cartera_id  uuid references sec.carteras(id),
  creado_en   timestamptz not null default now(),
  pregunta    text not null,
  herramientas jsonb not null default '[]',  -- llamadas y resultados
  respuesta   jsonb,                         -- bloques tipados
  auditor_ok  boolean
);

create table agent.propuestas (
  id         uuid primary key default gen_random_uuid(),
  cartera_id uuid not null references sec.carteras(id),
  traza_id   uuid references agent.trazas(id),
  estado     text not null default 'borrador' check (estado in ('borrador', 'enviada', 'en_revision', 'aprobada', 'cambiada', 'rechazada', 'ejecutada')),
  operacion  jsonb not null,
  historial  jsonb not null default '[]',    -- quién, cuándo y con qué cifras (MiFID II)
  creado_en  timestamptz not null default now()
);

-- RLS en todo; sin políticas = solo service_role.
do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('bronze','silver','ref','sec','gold','agent') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;
revoke all on schema bronze, silver, ref, sec, gold, agent from anon, authenticated;
