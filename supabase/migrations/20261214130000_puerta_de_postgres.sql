-- Hedge · lo que la puerta de Postgres necesita de la base (docs/plataforma.md §7, fase 3)
--
-- El cajón y el diario de Postgres (src/plataforma/almacen-postgres.ts) leen y escriben con el rol faro_app, dentro
-- de un espacio y como una persona: ven solo lo que dejan las políticas. Aquí va lo que no pueden hacer solos.

-- La clave siguiente de un cajón: `hilo-1`, `hilo-2`… Quien crea un documento no ve los de los demás (un cliente no
-- ve los hilos de otro), así que no puede contarlos: lo cuenta esta función, que mira todo el cajón del espacio.
-- Deja el cajón bloqueado para ese prefijo hasta que acabe la transacción: dos a la vez no reciben el mismo número.
-- Solo dice un número: no enseña ningún documento.
create function plataforma.cajon_siguiente(p_esquema text, p_tabla text, p_prefijo text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_actual();
  v_n bigint;
begin
  if v_espacio is null then
    raise exception 'No se ha entrado a ningún espacio.' using errcode = '42501';
  end if;
  if not exists (select 1 from plataforma.almacenes a where a.esquema = p_esquema and a.tabla = p_tabla and a.clase = 'cajon') then
    raise exception '%.% no es un cajón.', p_esquema, p_tabla using errcode = '42501';
  end if;
  if p_prefijo !~ '^[a-z][a-z0-9-]{0,30}-$' then
    raise exception 'El prefijo «%» no vale para una clave.', p_prefijo using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_espacio::text || '|' || p_esquema || '.' || p_tabla || '|' || p_prefijo, 0));
  execute format(
    'select coalesce(max(substr(clave, %s)::bigint), 0) + 1 from %I.%I where espacio_id = $1 and clave ~ %L',
    length(p_prefijo) + 1, p_esquema, p_tabla, '^' || p_prefijo || '[0-9]{1,15}$')
    into v_n using v_espacio;
  return v_n;
end $$;
revoke all on function plataforma.cajon_siguiente(text, text, text) from public;
grant execute on function plataforma.cajon_siguiente(text, text, text) to faro_app;

-- El documento, tal como se escribió ------------------------------------------------
-- jsonb no conserva el orden de las claves de un objeto, y el código sí cuenta con él (el reparto de una cartera modelo
-- sale en el orden del fichero; las sesiones de una visita, de la más vieja a la más nueva). Para que Postgres diga lo
-- mismo que un fichero, cada documento se guarda dos veces: `doc` (jsonb), que es lo que miran las políticas y las
-- columnas calculadas, y `escrito` (json), que es el texto exacto que se devuelve al leer. La base no deja que digan
-- cosas distintas. Lo que entra por una función que no trae el texto se queda con `escrito` vacío: vale `doc`.
create function plataforma.guardar_escrito(p_esquema text, p_tabla text, p_columna text) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('alter table %I.%I add column escrito json', p_esquema, p_tabla);
  execute format('alter table %I.%I add constraint %I check (escrito is null or escrito::jsonb = %I)',
                 p_esquema, p_tabla, p_tabla || '_escrito', p_columna);
end $$;
revoke all on function plataforma.guardar_escrito(text, text, text) from public;

do $$
declare a record;
begin
  for a in select esquema, tabla, clase from plataforma.almacenes loop
    perform plataforma.guardar_escrito(a.esquema, a.tabla, case a.clase when 'cajon' then 'doc' else 'apunte' end);
  end loop;
end $$;
select plataforma.guardar_escrito('plataforma', 'consumo', 'doc');
select plataforma.guardar_escrito('ref', 'documentos', 'datos');
select plataforma.guardar_escrito('silver', 'derivados', 'datos');

-- Un almacén nuevo (plataforma.crear_cajon o crear_diario) nace ya con su `escrito`.
create function plataforma.almacen_con_escrito() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform plataforma.guardar_escrito(new.esquema, new.tabla, case new.clase when 'cajon' then 'doc' else 'apunte' end);
  return new;
end $$;
create trigger con_escrito after insert on plataforma.almacenes
  for each row execute function plataforma.almacen_con_escrito();

-- La cola de un diario devuelve la última línea tal como se escribió.
drop function plataforma.diario_cola(text, text);
create function plataforma.diario_cola(p_esquema text, p_tabla text, out ultima json, out cuantas bigint)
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
  execute format('select coalesce(escrito, apunte::json) from %I.%I where espacio_id = $1 order by n desc limit 1', p_esquema, p_tabla)
    into ultima using v_espacio;
end $$;
revoke all on function plataforma.diario_cola(text, text) from public;
grant execute on function plataforma.diario_cola(text, text) to faro_app;

-- Abrir un enlace compartido, igual: el documento como se escribió.
drop function plataforma.abrir_compartida(text);
create function plataforma.abrir_compartida(p_id text, out espacio_id uuid, out doc json)
language sql stable security definer set search_path = '' as $$
  select c.espacio_id, coalesce(c.escrito, c.doc::json)
    from agent.compartidas c join plataforma.espacios e on e.id = c.espacio_id
   where c.clave = p_id and p_id ~ '^[A-Za-z0-9_-]{22}$' and (e.caduca_en is null or e.caduca_en > now())
   limit 1
$$;
revoke all on function plataforma.abrir_compartida(text) from public;
grant execute on function plataforma.abrir_compartida(text) to faro_app;

-- Sembrar un cajón: cada documento puede venir como `doc` o, para conservar su orden, como `escrito` (su JSON en un texto).
create or replace function public.faro_poner_en_cajon(p jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_de(p);
  v_a plataforma.almacenes;
  v_n integer;
begin
  select * into v_a from plataforma.almacenes a where a.esquema || '.' || a.tabla = p->>'almacen';
  if v_a is null or v_a.clase <> 'cajon' or v_a.dueno is not distinct from 'persona_actual' then
    raise exception '«%» no es un cajón que se pueda sembrar.', p->>'almacen';
  end if;
  execute format($f$
    insert into %I.%I (espacio_id, clave, doc, escrito)
    select $1, d->>'clave', coalesce((d->>'escrito')::jsonb, d->'doc'), (d->>'escrito')::json from jsonb_array_elements($2) d
    on conflict (espacio_id, clave) do update set doc = excluded.doc, escrito = excluded.escrito, cambiado_en = now()$f$, v_a.esquema, v_a.tabla)
    using v_espacio, coalesce(p->'documentos', '[]'::jsonb);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Una persona puesta al día por la puerta: su documento es el que llega.
create or replace function public.faro_poner_persona(p jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into sec.personas (espacio_id, clave, doc) values (plataforma.espacio_de(p), p->>'alias', p - 'espacio')
  on conflict (espacio_id, clave) do update set doc = excluded.doc, escrito = null, cambiado_en = now();
$$;

-- Un documento de referencia: `datos` o, para conservar su orden, `escrito` (su JSON en un texto); o `texto` (un CSV).
create or replace function public.faro_poner_documento(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := case when p->>'espacio' = 'publico' then null else plataforma.espacio_de(p) end;
begin
  if exists (select 1 from ref.documentos d where d.espacio_id is not distinct from v_espacio and d.nombre = p->>'nombre'
                and d.version = p->>'version' and d.vigente) then
    return 'igual';
  end if;
  update ref.documentos d set vigente = false where d.espacio_id is not distinct from v_espacio and d.nombre = p->>'nombre' and d.vigente;
  -- Una versión que ya estuvo (se vuelve atrás) se reactiva; si no, entra nueva.
  update ref.documentos d set vigente = true, cargado_en = now()
   where d.espacio_id is not distinct from v_espacio and d.nombre = p->>'nombre' and d.version = p->>'version';
  if not found then
    insert into ref.documentos (espacio_id, nombre, version, fuente, datos, escrito, texto)
    values (v_espacio, p->>'nombre', p->>'version', p->>'fuente', coalesce((p->>'escrito')::jsonb, p->'datos'), (p->>'escrito')::json, p->>'texto');
  end if;
  return 'puesto';
end $$;

-- El orden de las cosas ---------------------------------------------------------------
-- El catálogo, en el orden en que entró cada producto; las carteras de un cliente, en el orden en que las da su ficha.
alter table ref.productos add column orden bigint generated always as identity;
alter table sec.carteras add column posicion integer;
-- Una cartera que el cliente ya no tiene (un fichero nuevo trae otras) no se borra, con sus extractos: se retira.
alter table sec.carteras add column retirada_en timestamptz;

-- Las pérdidas de otros años, también tal como las escribió la entidad.
alter table sec.clientes add column perdidas_escritas json;
alter table sec.clientes add constraint clientes_perdidas_escritas check (perdidas_escritas is null or perdidas_escritas::jsonb = perdidas_anteriores);

-- Da de alta (o pone al día) un cliente con sus carteras, en el orden en que vienen. Devuelve su id.
-- p: {espacio?, alias, perfil, perfil_escala?, canal?, perdidas_anteriores? | perdidas_escritas? (su JSON en un texto), solo_estas?,
--     carteras: [{clave, nombre, servicio, servicio_supuesto?, entidad?, externa?}]}
-- solo_estas: las carteras del cliente que no vienen se retiran (dejan de verse; no se borra nada).
create or replace function public.faro_poner_cliente(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_de(p);
  v_cliente uuid;
  v_n integer;
begin
  insert into sec.clientes (espacio_id, alias, perfil_riesgo, perfil_escala, canal, perdidas_anteriores, perdidas_escritas)
  values (v_espacio, p->>'alias', p->>'perfil', p->>'perfil_escala', coalesce(p->>'canal', 'banca_privada'),
          coalesce((p->>'perdidas_escritas')::jsonb, p->'perdidas_anteriores', '[]'::jsonb), (p->>'perdidas_escritas')::json)
  on conflict (espacio_id, alias) do update
    set perfil_riesgo = excluded.perfil_riesgo, perfil_escala = excluded.perfil_escala, canal = excluded.canal,
        perdidas_anteriores = excluded.perdidas_anteriores, perdidas_escritas = excluded.perdidas_escritas
  returning id into v_cliente;

  insert into sec.carteras (espacio_id, cliente_id, cliente, clave, nombre, servicio, servicio_supuesto, entidad, externa, posicion)
  select v_espacio, v_cliente, p->>'alias', x.k->>'clave', x.k->>'nombre', x.k->>'servicio', coalesce((x.k->>'servicio_supuesto')::boolean, false),
         x.k->>'entidad', coalesce((x.k->>'externa')::boolean, false), x.posicion
    from jsonb_array_elements(coalesce(p->'carteras', '[]'::jsonb)) with ordinality as x(k, posicion)
   order by x.posicion
  on conflict (espacio_id, clave) do update
    set nombre = excluded.nombre, servicio = excluded.servicio, servicio_supuesto = excluded.servicio_supuesto,
        entidad = excluded.entidad, externa = excluded.externa, posicion = excluded.posicion, retirada_en = null
    where sec.carteras.cliente_id = excluded.cliente_id;
  get diagnostics v_n = row_count;
  if v_n <> jsonb_array_length(coalesce(p->'carteras', '[]'::jsonb)) then
    raise exception 'Alguna de esas carteras ya es de otro cliente de ese espacio.';
  end if;
  if coalesce((p->>'solo_estas')::boolean, false) then
    update sec.carteras k set retirada_en = now()
     where k.cliente_id = v_cliente and k.retirada_en is null
       and not exists (select 1 from jsonb_array_elements(coalesce(p->'carteras', '[]'::jsonb)) x where x->>'clave' = k.clave);
  end if;
  return v_cliente;
end $$;

-- Los ficheros de un espacio -----------------------------------------------------------
-- Hasta aquí, un espacio conocía cada fichero una vez y cada nombre una vez. No basta:
--   · la entidad manda cada mes «Movimientos.xlsx» con otro contenido: el nombre es el mismo y el fichero es otro;
--   · dos personas suben la misma ficha de un fondo: el fichero es el mismo y cada una tiene la suya.
-- Ahora una fila dice «este espacio conoce este fichero, con este nombre, de esta persona». Por un nombre se abre el
-- último que llegó. Lo que sube una persona solo lo abre ella (ni su gestora).
alter table bronze.espacio_ficheros drop constraint espacio_ficheros_pkey;
alter table bronze.espacio_ficheros drop constraint espacio_ficheros_espacio_id_nombre_key;
alter table bronze.espacio_ficheros add column id bigint generated always as identity primary key;
create unique index espacio_ficheros_uno on bronze.espacio_ficheros (espacio_id, fichero_id, nombre, coalesce(dueno, ''));
-- Qué es ese fichero para ese espacio: el mismo PDF puede ser el informe de una entidad y la ficha que sube un visitante.
alter table bronze.espacio_ficheros add column categoria text;
update bronze.espacio_ficheros ef set categoria = f.categoria from bronze.ficheros f where f.id = ef.fichero_id;
alter table bronze.espacio_ficheros alter column categoria set not null;
alter table bronze.espacio_ficheros add constraint espacio_ficheros_categoria_check
  check (categoria in ('movimientos', 'informe_cliente', 'estrategia', 'fondo', 'propuesta', 'referencia'));
create index espacio_ficheros_nombre on bronze.espacio_ficheros (espacio_id, nombre, id desc);

drop policy lee on bronze.espacio_ficheros;
create policy lee on bronze.espacio_ficheros for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual())
         and (case when origen = 'subida' then plataforma.es_mio(dueno) else dueno is null or plataforma.ve_a(dueno) end)
         and (not externo or plataforma.papel_actual() in ('cliente', 'sistema')));

-- Apunta un fichero (una vez, por su huella) y que este espacio lo conoce con ese nombre. Devuelve su id.
-- f: {nombre, tipo, categoria, sha256, bytes, origen, ruta_storage?, dueno?, externo?}
create or replace function plataforma.poner_fichero(p_espacio uuid, f jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_fichero uuid;
begin
  insert into bronze.ficheros (nombre, tipo, categoria, sha256, bytes, origen, ruta_storage)
  values (f->>'nombre', f->>'tipo', f->>'categoria', f->>'sha256', (f->>'bytes')::integer, coalesce(f->>'origen', 'importador'), f->>'ruta_storage')
  on conflict (sha256) do update set ruta_storage = coalesce(excluded.ruta_storage, bronze.ficheros.ruta_storage)
  returning id into v_fichero;
  insert into bronze.espacio_ficheros (espacio_id, fichero_id, nombre, dueno, externo, origen, categoria)
  values (p_espacio, v_fichero, f->>'nombre', f->>'dueno', coalesce((f->>'externo')::boolean, false), coalesce(f->>'origen', 'importador'), f->>'categoria')
  on conflict (espacio_id, fichero_id, nombre, coalesce(dueno, '')) do update
    set externo = excluded.externo, categoria = excluded.categoria, recibido_en = now();
  return v_fichero;
end $$;

-- Lo que sube una persona al chat (la ficha de un fondo, la propuesta de su banco): queda apuntado como suyo.
-- La llama la web, como esa persona. No guarda el contenido (va a Storage, por su huella): solo que existe y de quién es.
-- p: {nombre, tipo, categoria: 'fondo' | 'propuesta', sha256, bytes, ruta_storage?, dueno? (solo el sistema)}
create function plataforma.apuntar_subido(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_actual();
  -- Quien ha entrado. Solo el sistema (un trabajo, la siembra) puede apuntarlo a nombre de otra persona.
  v_persona text := coalesce(plataforma.persona_actual(), case when plataforma.papel_actual() = 'sistema' then nullif(p->>'dueno', '') end);
begin
  if v_espacio is null or v_persona is null then
    raise exception 'Para subir un fichero hay que entrar a un espacio como una persona.' using errcode = '42501';
  end if;
  if coalesce(p->>'categoria', '') not in ('fondo', 'propuesta') or coalesce(p->>'sha256', '') !~ '^[0-9a-f]{64}$'
     or coalesce(p->>'nombre', '') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$' or coalesce(p->>'tipo', '') not in ('pdf', 'xlsx', 'csv')
     or coalesce((p->>'bytes')::bigint, -1) not between 1 and 33554432 then
    raise exception 'Ese fichero no se puede apuntar como subido.' using errcode = '22023';
  end if;
  -- Un tope por persona, por si alguien sube sin parar: los cajones de lo subido ya olvidan lo más antiguo.
  if (select count(*) from bronze.espacio_ficheros ef where ef.espacio_id = v_espacio and ef.dueno = v_persona and ef.origen = 'subida') >= 500 then
    raise exception 'Esa persona ya ha subido demasiados ficheros.' using errcode = '54000';
  end if;
  return plataforma.poner_fichero(v_espacio, jsonb_build_object(
    'nombre', p->>'nombre', 'tipo', p->>'tipo', 'categoria', p->>'categoria', 'sha256', p->>'sha256', 'bytes', p->'bytes',
    'ruta_storage', p->>'ruta_storage', 'origen', 'subida', 'dueno', v_persona));
end $$;
revoke all on function plataforma.apuntar_subido(jsonb) from public;
grant execute on function plataforma.apuntar_subido(jsonb) to faro_app;

-- Carga un PDF partido en páginas y, si trae, lo que un lector sacó de él. Cada derivado puede venir como `datos` o,
-- para conservar su orden, como `escrito` (su JSON en un texto).
-- p: {espacio?, fichero: {nombre, categoria, sha256, bytes, origen, ruta_storage?, dueno?, externo?}, paginas: [{pagina, texto}],
--     derivados?: [{clase, cartera?, version_lector, datos | escrito}], valoraciones?: [{cartera, fecha, valor, rent_anio_pct, pagina}]}
create or replace function public.faro_importar_pdf(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_de(p);
  v_fichero uuid;
  v_paginas integer;
  x jsonb;
  v_cartera uuid;
begin
  v_fichero := plataforma.poner_fichero(v_espacio, (p->'fichero') || jsonb_build_object('tipo', 'pdf'));
  insert into bronze.paginas_pdf (fichero_id, pagina, texto)
  select v_fichero, (g->>'pagina')::integer, g->>'texto' from jsonb_array_elements(coalesce(p->'paginas', '[]'::jsonb)) g
  on conflict (fichero_id, pagina) do nothing;
  get diagnostics v_paginas = row_count;

  for x in select * from jsonb_array_elements(coalesce(p->'derivados', '[]'::jsonb)) loop
    v_cartera := null;
    if x->>'cartera' is not null then
      select id into v_cartera from sec.carteras where espacio_id = v_espacio and clave = x->>'cartera';
      if v_cartera is null then
        raise exception 'No existe la cartera «%» en ese espacio.', x->>'cartera';
      end if;
    end if;
    -- El mismo fichero leído otra vez sustituye a lo que se sacó de él. Lo que dijo otro fichero se queda: vale el último.
    delete from silver.derivados d
     where d.espacio_id = v_espacio and d.fichero_id = v_fichero and d.clase = x->>'clase' and d.cartera_id is not distinct from v_cartera;
    insert into silver.derivados (espacio_id, fichero_id, cartera_id, clase, version_lector, datos, escrito)
    values (v_espacio, v_fichero, v_cartera, x->>'clase', x->>'version_lector', coalesce((x->>'escrito')::jsonb, x->'datos'), (x->>'escrito')::json);
  end loop;

  insert into silver.valoraciones (espacio_id, cartera_id, fecha, valor, rent_anio_pct, fichero_id, pagina)
  select v_espacio, k.id, v.fecha, v.valor, v.rent_anio_pct, v_fichero, v.pagina
    from jsonb_to_recordset(coalesce(p->'valoraciones', '[]'::jsonb)) as v(cartera text, fecha date, valor numeric, rent_anio_pct numeric, pagina integer)
    join sec.carteras k on k.espacio_id = v_espacio and k.clave = v.cartera
  on conflict (cartera_id, fecha) do update set valor = excluded.valor, rent_anio_pct = excluded.rent_anio_pct,
        fichero_id = excluded.fichero_id, pagina = excluded.pagina;

  return jsonb_build_object('fichero_id', v_fichero, 'paginas_nuevas', v_paginas);
end $$;

-- Las políticas, de una vez por consulta -----------------------------------------------
-- `plataforma.ve_a(dueno)` dentro de una política se llama una vez por fila: con 10.000 hilos en un espacio, la gestora
-- tardaba un cuarto de segundo solo en esa comprobación (medido: `pnpm base medir`). Lo mismo, preguntado de otra forma,
-- se calcula una vez por consulta: «¿lo veo todo?» y «¿a quién veo?» son subconsultas que Postgres resuelve antes de
-- empezar, y además dejan usar el índice por dueño. `ve_a` y `es_mio` se quedan para las funciones; en las políticas no.
create function plataforma.ve_todo() returns boolean
language sql stable set search_path = '' as
$$ select coalesce(plataforma.papel_actual() in ('sistema', 'cumplimiento'), false) $$;

create function plataforma.soy_sistema() returns boolean
language sql stable set search_path = '' as
$$ select coalesce(plataforma.papel_actual() = 'sistema', false) $$;

-- Quien ha entrado, si es una persona (el sistema no es nadie).
create function plataforma.yo() returns text
language sql stable set search_path = '' as
$$ select case when plataforma.papel_actual() in ('cliente', 'gestor', 'cumplimiento') then plataforma.persona_actual() end $$;

-- A quién ve quien ha entrado, si no lo ve todo: un cliente, a sí mismo; una gestora, a sí misma y a sus clientes.
create function plataforma.visibles() returns setof text
language plpgsql stable security definer set search_path = '' rows 200 as $$
declare
  v_papel text := plataforma.papel_actual();
  v_yo text := plataforma.persona_actual();
begin
  if v_yo is null or v_papel not in ('cliente', 'gestor') then return; end if;
  return next v_yo;
  if v_papel = 'gestor' then
    return query select p.clave from sec.personas p
                  where p.espacio_id = plataforma.espacio_actual() and p.gestor = v_yo and p.clave <> v_yo;
  end if;
end $$;

revoke all on function plataforma.ve_todo(), plataforma.soy_sistema(), plataforma.yo(), plataforma.visibles() from public;
grant execute on function plataforma.ve_todo(), plataforma.soy_sistema(), plataforma.yo(), plataforma.visibles() to faro_app, service_role;

-- La misma condición, escrita para que se calcule una vez. No cambia a quién deja pasar.
create function plataforma.de_una_vez(p_condicion text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(regexp_replace(p_condicion,
    'plataforma\.ve_a\((\w+)\)', '((select plataforma.ve_todo()) or \1 in (select plataforma.visibles()))', 'g'),
    'plataforma\.es_mio\((\w+)\)', '((select plataforma.soy_sistema()) or \1 = (select plataforma.yo()))', 'g'),
    '(?<!SELECT )plataforma\.papel_actual\(\)', '(select plataforma.papel_actual())', 'g')
$$;

-- Reescribe así todas las políticas que aún preguntan fila a fila. Se puede llamar las veces que haga falta: una migración
-- que cree un almacén nuevo la llama al final (tests/base.test.ts comprueba que no queda ninguna).
create function plataforma.politicas_de_una_vez() returns integer
language plpgsql set search_path = '' as $$
declare
  p record;
  v_n integer := 0;
  v_fila_a_fila constant text := 'plataforma\.(ve_a|es_mio)\(|(?<!SELECT )plataforma\.papel_actual\(\)';
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check from pg_catalog.pg_policies
     where coalesce(qual, '') ~ v_fila_a_fila or coalesce(with_check, '') ~ v_fila_a_fila
  loop
    execute format('alter policy %I on %I.%I%s%s', p.policyname, p.schemaname, p.tablename,
      case when p.qual is not null then format(' using (%s)', plataforma.de_una_vez(p.qual)) else '' end,
      case when p.with_check is not null then format(' with check (%s)', plataforma.de_una_vez(p.with_check)) else '' end);
    v_n := v_n + 1;
  end loop;
  if exists (select 1 from pg_catalog.pg_policies where coalesce(qual, '') ~ v_fila_a_fila or coalesce(with_check, '') ~ v_fila_a_fila) then
    raise exception 'Queda alguna política que pregunta fila a fila y no se ha sabido reescribir.';
  end if;
  return v_n;
end $$;
revoke all on function plataforma.de_una_vez(text), plataforma.politicas_de_una_vez() from public;

select plataforma.politicas_de_una_vez();
