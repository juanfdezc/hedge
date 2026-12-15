-- Endurecer la plataforma (auditoría):
--   1. `plataforma.diario_cola`: en `agent.cumplimiento` devuelve solo `{ huella }` a quien no es cumplimiento/sistema,
--      y valida el rol en los diarios con permisos restringidos (`novedades`, `dudas`, `mcp_actas`).
--   2. Políticas RLS de escritura en `agent.frases`, `agent.escritas`, `agent.hilos` y `agent.actas`:
--      un cliente no puede auto-aprobar plantillas ni tocar las de la gestora; `cumplimiento` es solo lectura;
--      hilos MiFID II y actas firmadas no se borran por roles no-sistema.
--   3. `ref.comites`: cambiar `unique (fecha)` global por `unique (espacio_id, fecha)` para multi-espacio.
--   4. Cola de trabajos: pasar a `fallido` los trabajos atascados que superen `max_intentos` y evitar overflow en `power()`.
--   5. `faro_caducar_espacios`: incluir en huellas huérfanas los ficheros de `agent.ejemplos` (incluidos `no_entra`) y
--      respetar cualquier `sha256` aún pendiente en `agent.ejemplos` de otros espacios activos.
--   6. `plataforma.cerrar_espacio_de_visitante`: exigir haber entrado al espacio (`p_espacio = plataforma.espacio_actual()`).
--   7. Índices en claves foráneas de borrado en cascada.
--
-- No borra datos.

begin;

-- 1. `plataforma.diario_cola`: sin fugas entre usuarios ni saltos de RLS.
create or replace function plataforma.diario_cola(p_esquema text, p_tabla text, out ultima json, out cuantas bigint)
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_actual();
  v_papel text := plataforma.papel_actual();
  v_huella text;
begin
  if v_espacio is null then
    raise exception 'No se ha entrado a ningún espacio.' using errcode = '42501';
  end if;
  if not exists (select 1 from plataforma.almacenes a where a.esquema = p_esquema and a.tabla = p_tabla and a.clase = 'diario') then
    raise exception '%.% no es un diario.', p_esquema, p_tabla using errcode = '42501';
  end if;

  if p_esquema = 'agent' and p_tabla = 'novedades' and v_papel <> 'sistema' then
    raise exception 'Solo el sistema puede añadir novedades.' using errcode = '42501';
  end if;
  if p_esquema = 'agent' and p_tabla = 'dudas' and v_papel not in ('cliente', 'sistema') then
    raise exception 'Solo un cliente o el sistema puede apuntar dudas.' using errcode = '42501';
  end if;
  if p_esquema = 'agent' and p_tabla = 'mcp_actas' and v_papel not in ('cliente', 'gestor', 'sistema') then
    raise exception 'Sin permiso para apuntar en el acta MCP.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_espacio::text || '|' || p_esquema || '.' || p_tabla, 0));
  execute format('select count(*) from %I.%I where espacio_id = $1', p_esquema, p_tabla) into cuantas using v_espacio;

  if p_esquema = 'agent' and p_tabla = 'cumplimiento' then
    -- El encadenado solo necesita la huella anterior: nunca expone la pregunta, respuesta ni alias de otra persona.
    select apunte->>'huella' into v_huella
      from agent.cumplimiento
     where espacio_id = v_espacio
     order by n desc
     limit 1;
    ultima := case when v_huella is not null then json_build_object('huella', v_huella) else null end;
  elsif p_esquema = 'agent' and p_tabla in ('dudas', 'novedades', 'mcp_actas') and v_papel <> 'sistema' then
    ultima := null;
  else
    execute format('select coalesce(escrito, apunte::json) from %I.%I where espacio_id = $1 order by n desc limit 1', p_esquema, p_tabla)
      into ultima using v_espacio;
  end if;
end $$;
revoke all on function plataforma.diario_cola(text, text) from public;
grant execute on function plataforma.diario_cola(text, text) to faro_app;

-- 2. Endurecer políticas RLS de escritura en frases, escritas, hilos y actas.
drop policy if exists crea on agent.frases;
drop policy if exists cambia on agent.frases;
drop policy if exists quita on agent.frases;
create policy crea on agent.frases for insert to faro_app
  with check (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema')
      or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente' and doc->>'estado' = 'propuesta')));
create policy cambia on agent.frases for update to faro_app
  using (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema')
      or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente' and doc->>'estado' = 'propuesta')))
  with check (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema')
      or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente' and doc->>'estado' = 'propuesta')));
create policy quita on agent.frases for delete to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('gestor', 'sistema'));

drop policy if exists crea on agent.escritas;
drop policy if exists cambia on agent.escritas;
drop policy if exists quita on agent.escritas;
create policy crea on agent.escritas for insert to faro_app
  with check (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema')
      or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente' and doc->>'estado' in ('observada', 'sin_formato', 'propuesta'))));
create policy cambia on agent.escritas for update to faro_app
  using (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema')
      or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente' and doc->>'estado' in ('observada', 'sin_formato', 'propuesta'))))
  with check (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema')
      or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente' and doc->>'estado' in ('observada', 'sin_formato', 'propuesta'))));
create policy quita on agent.escritas for delete to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('gestor', 'sistema'));

drop policy if exists crea on agent.hilos;
drop policy if exists cambia on agent.hilos;
drop policy if exists quita on agent.hilos;
create policy crea on agent.hilos for insert to faro_app
  with check (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('cliente', 'gestor', 'sistema') and plataforma.ve_a(dueno));
create policy cambia on agent.hilos for update to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('cliente', 'gestor', 'sistema') and plataforma.ve_a(dueno))
  with check (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('cliente', 'gestor', 'sistema') and plataforma.ve_a(dueno));
create policy quita on agent.hilos for delete to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() = 'sistema');

drop policy if exists crea on agent.actas;
drop policy if exists cambia on agent.actas;
drop policy if exists quita on agent.actas;
create policy crea on agent.actas for insert to faro_app
  with check (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('cliente', 'gestor', 'sistema') and plataforma.ve_a(dueno));
create policy cambia on agent.actas for update to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('cliente', 'gestor', 'sistema') and plataforma.ve_a(dueno))
  with check (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() in ('cliente', 'gestor', 'sistema') and plataforma.ve_a(dueno));
create policy quita on agent.actas for delete to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.papel_actual() = 'sistema');

-- 3. `ref.comites`: unicidad por espacio y fecha, no global.
alter table ref.comites drop constraint if exists comites_fecha_key;
create unique index if not exists comites_espacio_fecha on ref.comites (espacio_id, fecha);

-- 4. Cola de trabajos: fin de bucles infinitos con poison pills y sin overflow en `power()`.
create or replace function public.faro_tomar_trabajo(p_quien text, p_minutos integer default 10) returns plataforma.trabajos
language plpgsql security definer set search_path = '' as $$
declare
  v_trabajo plataforma.trabajos;
begin
  -- Un trabajo interrumpido demasiadas veces (p. ej. OOM del trabajador) pasa a fallido en vez de reintentarse sin fin.
  update plataforma.trabajos t
     set estado = 'fallido', acabado_en = now(), tomado_hasta = null,
         error = coalesce(t.error, 'El trabajo ha superado el máximo de intentos tras interrumpirse.')
   where t.estado = 'tomado' and t.tomado_hasta < now() and t.intentos >= 5;

  update plataforma.trabajos t
     set estado = 'tomado', intentos = t.intentos + 1, tomado_por = p_quien, tomado_hasta = now() + make_interval(mins => p_minutos)
   where t.id = (
     select s.id from plataforma.trabajos s
      where s.disponible_en <= now()
        and (s.estado = 'pendiente' or (s.estado = 'tomado' and s.tomado_hasta < now()))
        and s.intentos < 5
      order by s.disponible_en, s.creado_en
      for update skip locked limit 1)
  returning t.* into v_trabajo;
  return v_trabajo;
end $$;
revoke all on function public.faro_tomar_trabajo(text, integer) from public, anon, authenticated;
grant execute on function public.faro_tomar_trabajo(text, integer) to service_role;

create or replace function public.faro_cerrar_trabajo(p_id uuid, p_quien text, p_error text default null, p_max_intentos integer default 5)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v plataforma.trabajos;
begin
  select * into v from plataforma.trabajos t where t.id = p_id for update;
  if v.id is null or v.estado <> 'tomado' or v.tomado_por is distinct from p_quien then
    return 'no_era_tuyo';
  end if;
  if p_error is null then
    update plataforma.trabajos t set estado = 'hecho', acabado_en = now(), tomado_hasta = null, error = null where t.id = p_id;
    return 'hecho';
  end if;
  if v.intentos < greatest(p_max_intentos, 1) then
    update plataforma.trabajos t
       set estado = 'pendiente', tomado_por = null, tomado_hasta = null, error = left(p_error, 2000),
           disponible_en = now() + make_interval(mins => least(power(2, least(greatest(v.intentos - 1, 0), 6))::integer, 60))
     where t.id = p_id;
    return 'otra_vez';
  end if;
  update plataforma.trabajos t set estado = 'fallido', acabado_en = now(), tomado_hasta = null, error = left(p_error, 2000) where t.id = p_id;
  return 'fallido';
end $$;
revoke all on function public.faro_cerrar_trabajo(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.faro_cerrar_trabajo(uuid, text, text, integer) to service_role;

-- 5. Caducar espacios: limpiar también originales que quedaron solo en `agent.ejemplos` (p. ej. `no_entra` o antes de ingerir)
--    y no borrar ningún `sha256` que siga vivo en `bronze.espacio_ficheros` o en `agent.ejemplos` de otro espacio.
create or replace function public.faro_caducar_espacios(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_espacios integer;
  v_rutas jsonb;
  v_huellas jsonb;
  v_huellas_ejemplos text[];
  v_ahora timestamptz := coalesce((p->>'ahora')::timestamptz, now());
begin
  select coalesce(array_agg(distinct e.doc->>'sha256') filter (where e.doc->>'sha256' is not null), array[]::text[])
    into v_huellas_ejemplos
    from agent.ejemplos e
    join plataforma.espacios s on s.id = e.espacio_id
   where s.clase = 'demo' and s.caduca_en <= v_ahora;

  delete from plataforma.espacios e where e.clase = 'demo' and e.caduca_en <= v_ahora;
  get diagnostics v_espacios = row_count;

  with huerfanos as (
    delete from bronze.ficheros f
     where not exists (select 1 from bronze.espacio_ficheros ef where ef.fichero_id = f.id)
       and not exists (select 1 from agent.ejemplos ej where ej.doc->>'sha256' = f.sha256)
    returning f.ruta_storage, f.sha256
  ),
  todas_huellas as (
    select sha256 from huerfanos
    union
    select h as sha256
      from unnest(v_huellas_ejemplos) as h
     where not exists (select 1 from bronze.ficheros bf where bf.sha256 = h)
       and not exists (select 1 from agent.ejemplos ej where ej.doc->>'sha256' = h)
  )
  select coalesce((select jsonb_agg(ruta_storage) filter (where ruta_storage is not null) from huerfanos), '[]'::jsonb),
         coalesce((select jsonb_agg(sha256) from todas_huellas), '[]'::jsonb)
    into v_rutas, v_huellas;

  return jsonb_build_object('espacios', v_espacios, 'rutas', v_rutas, 'huellas', v_huellas);
end $$;

-- 6. Cerrar espacio de visitante: exige haber entrado a ese espacio (tercera barrera).
create or replace function plataforma.cerrar_espacio_de_visitante(p_espacio uuid) returns boolean
language sql security definer set search_path = '' as $$
  with c as (
    update plataforma.espacios e set caduca_en = now() - interval '1 second'
     where e.id = p_espacio
       and p_espacio = plataforma.espacio_actual()
       and e.clase = 'demo'
       and e.caduca_en > now()
    returning 1
  )
  select exists (select 1 from c);
$$;
revoke all on function plataforma.cerrar_espacio_de_visitante(uuid) from public;
grant execute on function plataforma.cerrar_espacio_de_visitante(uuid) to faro_app;

-- 7. Índices faltantes para borrados en cascada y consultas por espacio/fichero.
create index if not exists trabajos_espacio on plataforma.trabajos (espacio_id) where espacio_id is not null;
create index if not exists espacios_plantilla on plataforma.espacios (plantilla_id) where plantilla_id is not null;
create index if not exists movimientos_fichero on silver.movimientos (fichero_id);
create index if not exists extractos_fichero on silver.extractos (fichero_id);
create index if not exists valoraciones_espacio on silver.valoraciones (espacio_id);
create index if not exists instantaneas_espacio on gold.instantaneas (espacio_id);

select plataforma.politicas_de_una_vez();

commit;
