-- Hedge · la plataforma (docs/plataforma.md, fase 2)
--
-- Un ESPACIO es la unidad de aislamiento: en un banco, una entidad; en la demo, cada visitante tiene el suyo.
-- Todo dato de cliente lleva su espacio_id. La web entra con el rol faro_app, que no puede saltarse las políticas
-- (RLS): en cada transacción «entra» a un espacio como una persona y solo ve lo que esa persona puede ver.
--
-- Tres barreras, cada una por su cuenta: el guardián (código), la puerta de datos atada a un espacio (código) y esta.
-- Lo que esta barrera para son los fallos del código de la web (olvidar un filtro, pedir otro espacio). Quien tenga
-- las credenciales de faro_app puede entrar al espacio que quiera: por eso no llegan al navegador.

create schema if not exists plataforma;

-- El rol de la web. Sin contraseña ni inicio de sesión aquí: se le da al desplegar (alter role … login password …).
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'faro_app') then
    create role faro_app nologin noinherit nobypassrls;
  end if;
end $$;
-- Quien aplica las migraciones puede ponerse en su piel para probar las políticas (set role faro_app).
grant faro_app to current_user;
grant usage on schema plataforma to faro_app;

-- Espacios ---------------------------------------------------------------
create table plataforma.espacios (
  id           uuid primary key default gen_random_uuid(),
  clase        text not null check (clase in ('plantilla', 'demo', 'entidad')),
  nombre       text not null check (length(nombre) between 1 and 120),
  plantilla_id uuid references plataforma.espacios(id),  -- de qué plantilla se copió
  creado_en    timestamptz not null default now(),
  caduca_en    timestamptz,                               -- null: no caduca
  check (clase <> 'demo' or caduca_en is not null)        -- un espacio de visitante siempre caduca
);
create unique index espacios_plantilla on plataforma.espacios (nombre) where clase = 'plantilla';
create index espacios_caducan on plataforma.espacios (caduca_en) where caduca_en is not null;
comment on table plataforma.espacios is
  'La unidad de aislamiento. plantilla: los clientes de la demo, nadie escribe en él. demo: la copia de un visitante, caduca. entidad: un banco.';

-- La plantilla de la demo nace con el esquema: la siembra (pnpm base sembrar) la llena.
insert into plataforma.espacios (clase, nombre) values ('plantilla', 'Orvenza Banca Privada');

-- Quién soy en esta transacción -------------------------------------------
-- Tres ajustes locales a la transacción (set local): el espacio, la persona y su papel.
create function plataforma.espacio_actual() returns uuid
language sql stable set search_path = '' as
$$ select nullif(current_setting('faro.espacio', true), '')::uuid $$;

create function plataforma.persona_actual() returns text
language sql stable set search_path = '' as
$$ select nullif(current_setting('faro.persona', true), '') $$;

-- cliente | gestor | cumplimiento | sistema (un trabajo o una página sin sesión, dentro de un espacio). Otro valor: nada.
create function plataforma.papel_actual() returns text
language sql stable set search_path = '' as
$$ select nullif(current_setting('faro.papel', true), '') $$;

-- El registro de almacenes: qué tabla es un cajón o un diario, y de quién es cada documento.
-- Lo usan las pruebas (ninguna tabla sin política) y, más adelante, la copia de una plantilla.
create table plataforma.almacenes (
  esquema    text not null,
  tabla      text not null,
  clase      text not null check (clase in ('cajon', 'diario')),
  dueno      text,            -- la expresión que da el dueño de un documento; null: es de todo el espacio
  lee        text not null,   -- la condición para leer, además de ser del espacio
  escribe    text not null,   -- la condición para escribir
  primary key (esquema, tabla)
);
alter table plataforma.almacenes enable row level security;

-- Un CAJÓN: documentos JSON con clave, dentro de un espacio. Es la forma en Postgres de `Cajon<T>` (src/almacen/cajon.ts).
--   p_dueno:   de quién es cada documento. Una expresión sobre (clave, doc), por ejemplo  doc->>'cliente';
--              'persona_actual' para que sea de quien lo crea; null si es de todo el espacio.
--   p_lee:     condición para leerlo, además de ser del espacio. Puede usar la columna dueno.
--   p_escribe: condición para crearlo, cambiarlo o quitarlo (por defecto, la de leer).
--   p_columnas: columnas calculadas de más, {nombre: expresión}, para consultar sin abrir el JSON.
create function plataforma.crear_cajon(
  p_esquema text, p_tabla text, p_dueno text default null, p_lee text default 'true', p_escribe text default null,
  p_columnas jsonb default '{}'::jsonb, p_comentario text default null
) returns void
language plpgsql set search_path = '' as $$
declare
  v_t text := format('%I.%I', p_esquema, p_tabla);
  v_escribe text := coalesce(p_escribe, p_lee);
  v_cols text := '';
  c record;
begin
  if p_dueno = 'persona_actual' then
    v_cols := ', dueno text not null default plataforma.persona_actual()';
  elsif p_dueno is not null then
    v_cols := format(', dueno text generated always as (%s) stored', p_dueno);
  end if;
  for c in select key, value from jsonb_each_text(p_columnas) loop
    v_cols := v_cols || format(', %I text generated always as (%s) stored', c.key, c.value);
  end loop;

  execute format($f$
    create table %s (
      espacio_id  uuid not null references plataforma.espacios(id) on delete cascade,
      clave       text not null check (length(clave) between 1 and 300),
      doc         jsonb not null,
      orden       bigint generated always as identity,   -- el orden en que se crearon
      creado_en   timestamptz not null default now(),
      cambiado_en timestamptz not null default now()
      %s,
      primary key (espacio_id, clave)
    )$f$, v_t, v_cols);
  execute format('create index %I on %s (espacio_id, orden)', p_tabla || '_orden', v_t);
  if p_dueno is not null then
    execute format('create index %I on %s (espacio_id, dueno)', p_tabla || '_dueno', v_t);
  end if;
  execute format('alter table %s enable row level security', v_t);
  execute format('create policy lee on %s for select to faro_app using (espacio_id = (select plataforma.espacio_actual()) and (%s))', v_t, p_lee);
  execute format('create policy crea on %s for insert to faro_app with check (espacio_id = (select plataforma.espacio_actual()) and (%s))', v_t, v_escribe);
  execute format('create policy cambia on %s for update to faro_app using (espacio_id = (select plataforma.espacio_actual()) and (%s)) with check (espacio_id = (select plataforma.espacio_actual()) and (%s))', v_t, v_escribe, v_escribe);
  execute format('create policy quita on %s for delete to faro_app using (espacio_id = (select plataforma.espacio_actual()) and (%s))', v_t, v_escribe);
  execute format('grant select, insert, update, delete on %s to faro_app', v_t);
  execute format('grant usage on schema %I to faro_app', p_esquema);
  if p_comentario is not null then
    execute format('comment on table %s is %L', v_t, p_comentario);
  end if;
  insert into plataforma.almacenes (esquema, tabla, clase, dueno, lee, escribe) values (p_esquema, p_tabla, 'cajon', p_dueno, p_lee, v_escribe);
end $$;

-- Un DIARIO: solo se añade, en orden, y no se cambia lo escrito (src/almacen/diario.ts). faro_app no puede cambiar
-- ni borrar una línea: no tiene el permiso, haya o no política.
--   p_anade: condición para añadir (por defecto, cualquiera del espacio).
create function plataforma.crear_diario(
  p_esquema text, p_tabla text, p_dueno text default null, p_lee text default 'true', p_anade text default 'true',
  p_columnas jsonb default '{}'::jsonb, p_comentario text default null
) returns void
language plpgsql set search_path = '' as $$
declare
  v_t text := format('%I.%I', p_esquema, p_tabla);
  v_cols text := '';
  c record;
begin
  if p_dueno is not null then
    v_cols := format(', dueno text generated always as (%s) stored', p_dueno);
  end if;
  for c in select key, value from jsonb_each_text(p_columnas) loop
    v_cols := v_cols || format(', %I text generated always as (%s) stored', c.key, c.value);
  end loop;
  execute format($f$
    create table %s (
      espacio_id uuid not null references plataforma.espacios(id) on delete cascade,
      n          bigint generated always as identity,     -- el orden en que entraron
      apunte     jsonb not null,
      creado_en  timestamptz not null default now()
      %s,
      primary key (espacio_id, n)
    )$f$, v_t, v_cols);
  if p_dueno is not null then
    execute format('create index %I on %s (espacio_id, dueno, n)', p_tabla || '_dueno', v_t);
  end if;
  execute format('alter table %s enable row level security', v_t);
  execute format('create policy lee on %s for select to faro_app using (espacio_id = (select plataforma.espacio_actual()) and (%s))', v_t, p_lee);
  execute format('create policy anade on %s for insert to faro_app with check (espacio_id = (select plataforma.espacio_actual()) and (%s))', v_t, p_anade);
  execute format('grant select, insert on %s to faro_app', v_t);
  execute format('grant usage on schema %I to faro_app', p_esquema);
  if p_comentario is not null then
    execute format('comment on table %s is %L', v_t, p_comentario);
  end if;
  insert into plataforma.almacenes (esquema, tabla, clase, dueno, lee, escribe) values (p_esquema, p_tabla, 'diario', p_dueno, p_lee, p_anade);
end $$;

-- La cola de un diario: la última línea y cuántas hay, con el diario bloqueado hasta que acabe la transacción.
-- Así dos instancias que añaden a la vez no ven la misma «última» y una cadena de huellas no se rompe.
-- Hace falta aunque quien añade no pueda leer el diario (un cliente apunta en cumplimiento y no lo lee).
create function plataforma.diario_cola(p_esquema text, p_tabla text, out ultima jsonb, out cuantas bigint)
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_actual();
begin
  if v_espacio is null then
    raise exception 'No se ha entrado a ningún espacio.' using errcode = '42501';
  end if;
  if not exists (select 1 from plataforma.almacenes a where a.esquema = p_esquema and a.tabla = p_tabla and a.clase = 'diario') then
    raise exception '%.% no es un diario.', p_esquema, p_tabla using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_espacio::text || '|' || p_esquema || '.' || p_tabla, 0));
  execute format('select count(*) from %I.%I where espacio_id = $1', p_esquema, p_tabla) into cuantas using v_espacio;
  execute format('select apunte from %I.%I where espacio_id = $1 order by n desc limit 1', p_esquema, p_tabla) into ultima using v_espacio;
end $$;
revoke all on function plataforma.diario_cola(text, text) from public;
grant execute on function plataforma.diario_cola(text, text) to faro_app;

revoke all on function plataforma.crear_cajon(text, text, text, text, text, jsonb, text) from public;
revoke all on function plataforma.crear_diario(text, text, text, text, text, jsonb, text) from public;

-- Topes de gasto (src/plataforma/topes.ts): contadores por día, entre todos los espacios. No llevan datos de cliente:
-- la clave dice el día, el recurso y, si es de una visita, su identificador de sesión.
create table plataforma.consumo (
  clave       text primary key check (length(clave) between 1 and 300),
  doc         jsonb not null,
  orden       bigint generated always as identity,
  creado_en   timestamptz not null default now(),
  cambiado_en timestamptz not null default now()
);
alter table plataforma.consumo enable row level security;
create policy todos on plataforma.consumo for all to faro_app using (true) with check (true);
grant select, insert, update, delete on plataforma.consumo to faro_app;
comment on table plataforma.consumo is 'Los contadores de los topes de gasto: por día y recurso, y por visita. Sin espacio: el tope del día es de todos.';

-- La cola de trabajos: lo que no se hace mientras alguien espera (escribir una plantilla, leer un fichero, el lunes).
create table plataforma.trabajos (
  id            uuid primary key default gen_random_uuid(),
  espacio_id    uuid references plataforma.espacios(id) on delete cascade,  -- null: de la plataforma (datos públicos, caducar espacios)
  tipo          text not null check (length(tipo) between 1 and 60),
  carga         jsonb not null default '{}'::jsonb,
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'tomado', 'hecho', 'fallido')),
  intentos      integer not null default 0,
  disponible_en timestamptz not null default now(),
  tomado_por    text,
  tomado_hasta  timestamptz,                    -- si quien lo tomó muere, vuelve a estar disponible
  error         text,
  creado_en     timestamptz not null default now(),
  acabado_en    timestamptz
);
create index trabajos_pendientes on plataforma.trabajos (disponible_en) where estado in ('pendiente', 'tomado');
alter table plataforma.trabajos enable row level security;
-- La web solo encola, en su espacio. Tomar y cerrar trabajos lo hace el servicio de trabajos, no faro_app.
create policy encola on plataforma.trabajos for insert to faro_app
  with check (espacio_id = (select plataforma.espacio_actual()) and estado = 'pendiente' and intentos = 0 and tomado_por is null);
create policy ve on plataforma.trabajos for select to faro_app using (espacio_id = (select plataforma.espacio_actual()));
grant select, insert on plataforma.trabajos to faro_app;

-- Toma el siguiente trabajo disponible, de una vez (dos trabajadores no toman el mismo). Solo el servicio de trabajos.
create function public.faro_tomar_trabajo(p_quien text, p_minutos integer default 10) returns plataforma.trabajos
language sql security definer set search_path = '' as $$
  update plataforma.trabajos t
     set estado = 'tomado', intentos = t.intentos + 1, tomado_por = p_quien, tomado_hasta = now() + make_interval(mins => p_minutos)
   where t.id = (
     select s.id from plataforma.trabajos s
      where s.disponible_en <= now() and (s.estado = 'pendiente' or (s.estado = 'tomado' and s.tomado_hasta < now()))
      order by s.disponible_en, s.creado_en
      for update skip locked limit 1)
  returning t.*;
$$;
revoke all on function public.faro_tomar_trabajo(text, integer) from public, anon, authenticated;
grant execute on function public.faro_tomar_trabajo(text, integer) to service_role;

-- Accesos del MCP: un token por persona. Solo se guarda su huella (sha256), nunca el token.
create table plataforma.accesos (
  id           uuid primary key default gen_random_uuid(),
  espacio_id   uuid not null references plataforma.espacios(id) on delete cascade,
  persona      text not null,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  nota         text,
  creado_en    timestamptz not null default now(),
  caduca_en    timestamptz,
  revocado_en  timestamptz,
  usado_en     timestamptz
);
create index accesos_persona on plataforma.accesos (espacio_id, persona);
alter table plataforma.accesos enable row level security;
-- Sin políticas para faro_app: un token se resuelve con la función de abajo, que no enseña la tabla.

-- De un token (su huella) a quién es: el espacio y la persona. Null si no existe, está revocado o ha caducado.
create function plataforma.resolver_acceso(p_token_sha256 text, out espacio_id uuid, out persona text)
language plpgsql security definer set search_path = '' as $$
begin
  update plataforma.accesos a set usado_en = now()
   where a.token_sha256 = p_token_sha256 and a.revocado_en is null and (a.caduca_en is null or a.caduca_en > now())
     and exists (select 1 from plataforma.espacios e where e.id = a.espacio_id and (e.caduca_en is null or e.caduca_en > now()))
  returning a.espacio_id, a.persona into espacio_id, persona;
end $$;
revoke all on function plataforma.resolver_acceso(text) from public;
grant execute on function plataforma.resolver_acceso(text) to faro_app;

-- Un espacio se ve a sí mismo (su nombre, cuándo caduca), y nada más.
alter table plataforma.espacios enable row level security;
create policy el_suyo on plataforma.espacios for select to faro_app using (id = (select plataforma.espacio_actual()));
grant select on plataforma.espacios to faro_app;

revoke all on schema plataforma from anon, authenticated;
