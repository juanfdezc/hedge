-- Un espacio vacío para quien prueba Hedge con sus propios datos (15/12, decisión 93).
--
-- Quien entra a probar Hedge no empieza en la sala de los ejemplos: recibe un espacio suyo, sin clientes, y sube su
-- extracto o su informe. Los ejemplos (Lucía, Pablo…) siguen en su propio espacio, el de «ver un ejemplo».
--   · El espacio vacío copia de la plantilla solo lo que no es de un cliente: la gestora y cumplimiento (para ver el otro
--     lado), los interruptores generales, el catálogo de productos, los documentos de la entidad (comité, calendario,
--     escenarios, agenda de la gestora), los comités con su cartera modelo, los informes de estrategia, los formatos de
--     banco ya aprendidos y las respuestas fijas aprobadas. Ningún cliente, cartera, extracto, hilo ni objetivo.
--   · Cerrar un espacio de visitante ahora («Borrar mis datos ahora»): deja de valer en ese momento y el trabajador lo
--     borra con sus ficheros en su siguiente pasada, como uno caducado.
--
-- No borra datos.

begin;

alter table plataforma.espacios add column vacio boolean not null default false;

-- Lo común de un espacio: lo de la entidad, sin nada de ningún cliente.
create function plataforma.copiar_lo_comun(p_origen uuid, p_destino uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_com jsonb;
  a record;
  v_cols text;
  v_donde text;
begin
  select coalesce(jsonb_object_agg(x.id, gen_random_uuid()), '{}'::jsonb) into v_com from ref.comites x where x.espacio_id = p_origen;

  -- Los informes de estrategia del banco (buscar_informes), no los ficheros de un cliente.
  insert into bronze.espacio_ficheros (espacio_id, fichero_id, nombre, dueno, externo, origen, recibido_en, categoria)
  select p_destino, x.fichero_id, x.nombre, x.dueno, x.externo, x.origen, x.recibido_en, x.categoria
    from bronze.espacio_ficheros x where x.espacio_id = p_origen and x.origen <> 'subida' and x.categoria = 'estrategia' order by x.id;

  insert into ref.productos (isin, nombre, tipo, cotiza, clase, clasificacion_supuesta, espacio_id)
  select x.isin, x.nombre, x.tipo, x.cotiza, x.clase, x.clasificacion_supuesta, p_destino from ref.productos x where x.espacio_id = p_origen order by x.orden;
  insert into ref.documentos (espacio_id, nombre, version, fuente, datos, texto, vigente, cargado_en, escrito)
  select p_destino, x.nombre, x.version, x.fuente, x.datos, x.texto, x.vigente, x.cargado_en, x.escrito from ref.documentos x where x.espacio_id = p_origen;
  insert into ref.comites (id, fecha, titulo, fichero_id, espacio_id)
  select (v_com->>x.id::text)::uuid, x.fecha, x.titulo, x.fichero_id, p_destino from ref.comites x where x.espacio_id = p_origen;
  insert into ref.cartera_modelo (comite_id, perfil, clase, peso, pagina)
  select (v_com->>x.comite_id::text)::uuid, x.perfil, x.clase, x.peso, x.pagina from ref.cartera_modelo x where v_com ? x.comite_id::text;

  -- De los almacenes de partida, solo lo que no es de un cliente.
  for a in select * from plataforma.almacenes
            where de_partida and (esquema, tabla) in (('sec', 'personas'), ('sec', 'controles'), ('ref', 'formatos'),
                                                      ('ref', 'empresas_aprendidas'), ('agent', 'frases'), ('agent', 'escritas'))
            order by esquema, tabla loop
    v_cols := 'clave, doc, escrito, creado_en, cambiado_en' || case when a.dueno = 'persona_actual' then ', dueno' else '' end;
    v_donde := case
      when (a.esquema, a.tabla) = ('sec', 'personas') then ' and doc->>''rol'' <> ''cliente'''
      when (a.esquema, a.tabla) = ('sec', 'controles') then ' and clave = ''*'''
      else '' end;
    execute format('insert into %I.%I (espacio_id, %s) select $2, %s from %I.%I where espacio_id = $1%s order by orden',
                   a.esquema, a.tabla, v_cols, v_cols, a.esquema, a.tabla, v_donde) using p_origen, p_destino;
  end loop;
end $$;
revoke all on function plataforma.copiar_lo_comun(uuid, uuid) from public;

-- Abrir un espacio vacío: como uno de visitante, con el mismo plazo, el mismo máximo y el mismo cerrojo, pero sin clientes.
create function plataforma.abrir_espacio_vacio(p_horas integer default 48, p_maximo integer default 300, out espacio uuid, out hasta timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_plantilla uuid := plataforma.plantilla();
  v_horas integer := least(greatest(coalesce(p_horas, 48), 1), 168);
  v_maximo integer := least(greatest(coalesce(p_maximo, 300), 1), 5000);
begin
  if v_plantilla is null then
    raise exception 'La base no tiene la plantilla de la demo.' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('plataforma.abrir_espacio_de_visitante', 0));
  if (select count(*) from plataforma.espacios e where e.clase = 'demo' and e.caduca_en > now()) >= v_maximo then
    raise exception 'Ahora mismo hay demasiados espacios de prueba abiertos.' using errcode = '54000';
  end if;
  insert into plataforma.espacios as e (clase, nombre, plantilla_id, caduca_en, vacio)
  values ('demo', 'Tus datos', v_plantilla, now() + make_interval(hours => v_horas), true)
  returning e.id, e.caduca_en into espacio, hasta;
  perform plataforma.copiar_lo_comun(v_plantilla, espacio);
end $$;
revoke all on function plataforma.abrir_espacio_vacio(integer, integer) from public;
grant execute on function plataforma.abrir_espacio_vacio(integer, integer) to faro_app;

-- «Borrar mis datos ahora»: un espacio de visitante deja de valer ya; el trabajador lo borra en su siguiente pasada.
-- Solo los de visitante (nunca la plantilla ni el de una entidad). La web solo lo pide con el espacio de la cookie firmada.
create function plataforma.cerrar_espacio_de_visitante(p_espacio uuid) returns boolean
language sql security definer set search_path = '' as $$
  with c as (
    update plataforma.espacios e set caduca_en = now() - interval '1 second'
     where e.id = p_espacio and e.clase = 'demo' and e.caduca_en > now()
    returning 1
  )
  select exists (select 1 from c);
$$;
revoke all on function plataforma.cerrar_espacio_de_visitante(uuid) from public;
grant execute on function plataforma.cerrar_espacio_de_visitante(uuid) to faro_app;

commit;
