-- Faro · importador
-- El importador (pnpm importar) lee y valida el fichero en TypeScript y llama a estas funciones,
-- que escriben bronze, silver, sec, ref y gold en una sola transacción.
-- Solo service_role puede ejecutarlas: las capas siguen sin exponerse a la API pública.

-- Un ISIN que no estaba en el catálogo se clasifica por su nombre y queda marcado hasta que alguien lo confirme.
alter table ref.productos add column if not exists clasificacion_supuesta boolean not null default false;

-- Copia original de cada fichero, privada.
insert into storage.buckets (id, name, public) values ('ficheros', 'ficheros', false) on conflict (id) do nothing;

-- Catálogo de productos para clasificar los movimientos antes de importar.
create or replace function public.faro_catalogo_productos()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(isin, jsonb_build_object(
    'nombre', nombre, 'tipo', tipo, 'cotiza', cotiza, 'clase', clase, 'clasificacion_supuesta', clasificacion_supuesta)), '{}'::jsonb)
  from ref.productos;
$$;

-- Extracto de movimientos (Excel). Devuelve qué ha hecho: nuevo, actualizado o duplicado.
create or replace function public.faro_importar_extracto(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fichero uuid;
  v_cliente uuid;
  v_cartera uuid;
  v_anterior uuid;
  v_estado text;
  v_movs integer;
begin
  -- Mismo fichero (misma huella): no se duplica nada. Solo se completa lo que faltara.
  select id into v_fichero from bronze.ficheros where sha256 = p->'fichero'->>'sha256';
  if found then
    update bronze.ficheros set ruta_storage = p->'fichero'->>'ruta_storage'
     where id = v_fichero and ruta_storage is null and p->'fichero'->>'ruta_storage' is not null;
    select id into v_cartera from sec.carteras where fichero_id = v_fichero limit 1;
    if v_cartera is not null and not exists (select 1 from gold.instantaneas where cartera_id = v_cartera) then
      insert into gold.instantaneas (cartera_id, version_motor, tipo, datos)
      select v_cartera, p->>'version_motor', i->>'tipo', i->'datos' from jsonb_array_elements(p->'instantaneas') i;
    end if;
    return jsonb_build_object('estado', 'duplicado', 'fichero_id', v_fichero, 'cartera_id', v_cartera);
  end if;

  insert into bronze.ficheros (nombre, tipo, categoria, sha256, bytes, origen, ruta_storage)
  select x.nombre, x.tipo, 'movimientos', x.sha256, x.bytes, x.origen, x.ruta_storage
    from jsonb_to_record(p->'fichero') as x(nombre text, tipo text, sha256 text, bytes integer, origen text, ruta_storage text)
  returning id into v_fichero;

  insert into bronze.filas_excel (fichero_id, hoja, fila, datos)
  select v_fichero, f->>'hoja', (f->>'fila')::integer, f->'datos' from jsonb_array_elements(p->'filas') f;

  -- Productos nuevos. Los que ya existen no se tocan: su ficha manda sobre la del fichero.
  insert into ref.productos (isin, nombre, tipo, cotiza, clase, clasificacion_supuesta)
  select x.isin, x.nombre, x.tipo, x.cotiza, x.clase, x.clasificacion_supuesta
    from jsonb_to_recordset(p->'productos') as x(isin text, nombre text, tipo text, cotiza boolean, clase text, clasificacion_supuesta boolean)
  on conflict (isin) do nothing;

  -- Cliente: si ya existe se usa tal cual (sus datos los cuida el gestor).
  insert into sec.clientes (alias, nombre, entidad, perfil_riesgo, gestor)
  select x.alias, x.nombre, x.entidad, x.perfil_riesgo, x.gestor
    from jsonb_to_record(p->'cliente') as x(alias text, nombre text, entidad text, perfil_riesgo text, gestor text)
  on conflict (alias) do nothing;
  select id into v_cliente from sec.clientes where alias = p->'cliente'->>'alias';

  -- Cartera: un extracto trae el histórico completo, así que uno nuevo sustituye los movimientos del anterior.
  select id, fichero_id into v_cartera, v_anterior from sec.carteras where cliente_id = v_cliente and nombre = p->'cartera'->>'nombre';
  if v_cartera is null then
    insert into sec.carteras (cliente_id, nombre, servicio, servicio_supuesto, fichero_id)
    values (v_cliente, p->'cartera'->>'nombre', p->'cartera'->>'servicio', coalesce((p->'cartera'->>'servicio_supuesto')::boolean, false), v_fichero)
    returning id into v_cartera;
    v_estado := 'nuevo';
  else
    delete from silver.movimientos where cartera_id = v_cartera;
    update sec.carteras set fichero_id = v_fichero where id = v_cartera;
    v_estado := 'actualizado';
  end if;

  insert into silver.movimientos (cartera_id, fichero_id, fila, fecha, tipo, isin, producto, participaciones, precio, importe, comision, retencion)
  select v_cartera, v_fichero, x.fila, x.fecha, x.tipo, x.isin, x.producto, x.participaciones, x.precio, x.importe, x.comision, x.retencion
    from jsonb_to_recordset(p->'movimientos') as x(fila integer, fecha date, tipo text, isin text, producto text,
         participaciones numeric, precio numeric, importe numeric, comision numeric, retencion numeric);
  get diagnostics v_movs = row_count;

  insert into gold.instantaneas (cartera_id, version_motor, tipo, datos)
  select v_cartera, p->>'version_motor', i->>'tipo', i->'datos' from jsonb_array_elements(p->'instantaneas') i;

  return jsonb_build_object('estado', v_estado, 'fichero_id', v_fichero, 'cliente_id', v_cliente,
                            'cartera_id', v_cartera, 'movimientos', v_movs, 'sustituye_a', v_anterior);
end;
$$;

-- PDF (informe de cliente o de estrategia), partido en páginas.
create or replace function public.faro_importar_pdf(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fichero uuid;
  v_estado text := 'nuevo';
  v_paginas integer;
begin
  select id into v_fichero from bronze.ficheros where sha256 = p->'fichero'->>'sha256';
  if found then
    v_estado := 'duplicado';
    update bronze.ficheros set ruta_storage = p->'fichero'->>'ruta_storage'
     where id = v_fichero and ruta_storage is null and p->'fichero'->>'ruta_storage' is not null;
  else
    insert into bronze.ficheros (nombre, tipo, categoria, sha256, bytes, origen, ruta_storage)
    select x.nombre, 'pdf', x.categoria, x.sha256, x.bytes, x.origen, x.ruta_storage
      from jsonb_to_record(p->'fichero') as x(nombre text, categoria text, sha256 text, bytes integer, origen text, ruta_storage text)
    returning id into v_fichero;
  end if;

  -- Un fichero ya registrado sin páginas (como los del reto) se completa aquí.
  insert into bronze.paginas_pdf (fichero_id, pagina, texto)
  select v_fichero, (g->>'pagina')::integer, g->>'texto' from jsonb_array_elements(p->'paginas') g
  on conflict (fichero_id, pagina) do nothing;
  get diagnostics v_paginas = row_count;

  return jsonb_build_object('estado', v_estado, 'fichero_id', v_fichero, 'paginas_nuevas', v_paginas);
end;
$$;

revoke all on function public.faro_catalogo_productos() from public, anon, authenticated;
revoke all on function public.faro_importar_extracto(jsonb) from public, anon, authenticated;
revoke all on function public.faro_importar_pdf(jsonb) from public, anon, authenticated;
grant execute on function public.faro_catalogo_productos() to service_role;
grant execute on function public.faro_importar_extracto(jsonb) to service_role;
grant execute on function public.faro_importar_pdf(jsonb) to service_role;
