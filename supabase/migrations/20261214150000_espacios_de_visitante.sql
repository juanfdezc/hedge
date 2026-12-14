-- La fase 5 de la plataforma (docs/plataforma.md §4 y §9, decisión 89): un espacio por visitante.
--
-- Cada visitante de la demo recibe su espacio: una copia de la plantilla que caduca (48 horas si no se dice otra cosa).
-- Lo que hace dentro (preguntar, compartir, subir un cliente de ejemplo) solo lo ve él, y desaparece con el espacio.
--   · La copia: clientes, carteras, extractos, movimientos, valoraciones, lo que se leyó de cada PDF, el catálogo y los
--     documentos de la entidad, y los almacenes «de partida» (las personas, la memoria de la demo, los hilos…). No se
--     copia lo que pasa al usarlo (conversaciones, recibos, el registro de cumplimiento): un espacio nuevo empieza limpio.
--     Los ficheros originales y sus páginas no se copian: se comparten por su huella.
--   · Abrirlo lo puede pedir la web (faro_app), con un máximo de espacios vivos a la vez. Caducarlo, solo el servicio.
--   · Los clientes de ejemplo que sube un visitante: la web deja el fichero y un trabajo; el servicio de ingesta lo lee
--     aparte y escribe el resultado en agent.ejemplos.
--
-- No borra datos.

begin;

-- Qué almacenes son «de partida»: lo que un espacio nuevo hereda de su plantilla.
alter table plataforma.almacenes add column de_partida boolean not null default false;
update plataforma.almacenes set de_partida = true
 where (esquema, tabla) in (('sec', 'personas'), ('sec', 'controles'), ('ref', 'formatos'), ('ref', 'empresas_aprendidas'),
                            ('agent', 'hilos'), ('agent', 'objetivos'), ('agent', 'vigias'), ('agent', 'compromisos'), ('agent', 'notas'),
                            ('agent', 'actas'), ('agent', 'frases'), ('agent', 'escritas'), ('agent', 'novedades'), ('agent', 'carpeta'));

-- Los clientes de ejemplo que sube un visitante (src/plataforma/ejemplos.ts). La clave es el id del trabajo que lo lee.
-- Lo escribe el servicio de ingesta (como el sistema); lo leen el sistema (la página de entrar, que aún no es nadie) y la gestora.
select plataforma.crear_cajon('agent', 'ejemplos',
  p_lee     => $$plataforma.papel_actual() in ('sistema', 'gestor', 'cumplimiento')$$,
  p_escribe => $$plataforma.papel_actual() = 'sistema'$$,
  p_columnas => '{"estado": "doc->>''estado''"}',
  p_comentario => 'Los clientes de ejemplo que ha subido el visitante de este espacio: el fichero, cómo va su lectura y, si entró, quién es.');

-- Copiar un espacio en otro ---------------------------------------------------------
-- Los ids (clientes, carteras, extractos, comités) son nuevos en la copia; las claves con las que los nombra el código
-- (alias, clave de cartera, nombre de fichero) son las mismas. Solo para quien abre un espacio de visitante.
create function plataforma.copiar_espacio(p_origen uuid, p_destino uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cli jsonb;
  v_car jsonb;
  v_ext jsonb;
  v_com jsonb;
  a record;
  v_cols text;
begin
  select coalesce(jsonb_object_agg(x.id, gen_random_uuid()), '{}'::jsonb) into v_cli from sec.clientes x where x.espacio_id = p_origen;
  select coalesce(jsonb_object_agg(x.id, gen_random_uuid()), '{}'::jsonb) into v_car from sec.carteras x where x.espacio_id = p_origen;
  select coalesce(jsonb_object_agg(x.id, gen_random_uuid()), '{}'::jsonb) into v_ext from silver.extractos x where x.espacio_id = p_origen;
  select coalesce(jsonb_object_agg(x.id, gen_random_uuid()), '{}'::jsonb) into v_com from ref.comites x where x.espacio_id = p_origen;

  insert into sec.clientes (id, alias, nombre, entidad, perfil_riesgo, perfil_escala, gestor, espacio_id, canal, perdidas_anteriores, perdidas_escritas)
  select (v_cli->>x.id::text)::uuid, x.alias, x.nombre, x.entidad, x.perfil_riesgo, x.perfil_escala, x.gestor, p_destino, x.canal, x.perdidas_anteriores, x.perdidas_escritas
    from sec.clientes x where x.espacio_id = p_origen;
  insert into sec.carteras (id, cliente_id, nombre, servicio, servicio_supuesto, divisa, fichero_id, espacio_id, clave, cliente, entidad, externa, posicion, retirada_en)
  select (v_car->>x.id::text)::uuid, (v_cli->>x.cliente_id::text)::uuid, x.nombre, x.servicio, x.servicio_supuesto, x.divisa, x.fichero_id, p_destino,
         x.clave, x.cliente, x.entidad, x.externa, x.posicion, x.retirada_en
    from sec.carteras x where x.espacio_id = p_origen;

  insert into bronze.espacio_ficheros (espacio_id, fichero_id, nombre, dueno, externo, origen, recibido_en, categoria)
  select p_destino, x.fichero_id, x.nombre, x.dueno, x.externo, x.origen, x.recibido_en, x.categoria
    from bronze.espacio_ficheros x where x.espacio_id = p_origen and x.origen <> 'subida' order by x.id;

  insert into silver.extractos (id, espacio_id, cartera_id, fichero_id, vigente, formato, version_lector, recibido_en)
  select (v_ext->>x.id::text)::uuid, p_destino, (v_car->>x.cartera_id::text)::uuid, x.fichero_id, x.vigente, x.formato, x.version_lector, x.recibido_en
    from silver.extractos x where x.espacio_id = p_origen;
  insert into silver.movimientos (cartera_id, fichero_id, fila, fecha, tipo, isin, producto, participaciones, precio, importe, comision, retencion, extracto_id, espacio_id)
  select (v_car->>x.cartera_id::text)::uuid, x.fichero_id, x.fila, x.fecha, x.tipo, x.isin, x.producto, x.participaciones, x.precio, x.importe, x.comision,
         x.retencion, (v_ext->>x.extracto_id::text)::uuid, p_destino
    from silver.movimientos x where x.espacio_id = p_origen;
  insert into silver.valoraciones (cartera_id, fecha, valor, rent_anio_pct, fichero_id, pagina, espacio_id)
  select (v_car->>x.cartera_id::text)::uuid, x.fecha, x.valor, x.rent_anio_pct, x.fichero_id, x.pagina, p_destino
    from silver.valoraciones x where x.espacio_id = p_origen;
  insert into silver.derivados (espacio_id, fichero_id, cartera_id, clase, version_lector, datos, creado_en, escrito)
  select p_destino, x.fichero_id, (v_car->>x.cartera_id::text)::uuid, x.clase, x.version_lector, x.datos, x.creado_en, x.escrito
    from silver.derivados x where x.espacio_id = p_origen;
  insert into gold.instantaneas (cartera_id, calculado_en, version_motor, tipo, datos, espacio_id, extracto_id)
  select (v_car->>x.cartera_id::text)::uuid, x.calculado_en, x.version_motor, x.tipo, x.datos, p_destino, (v_ext->>x.extracto_id::text)::uuid
    from gold.instantaneas x where x.espacio_id = p_origen;

  insert into ref.productos (isin, nombre, tipo, cotiza, clase, clasificacion_supuesta, espacio_id)
  select x.isin, x.nombre, x.tipo, x.cotiza, x.clase, x.clasificacion_supuesta, p_destino from ref.productos x where x.espacio_id = p_origen order by x.orden;
  insert into ref.documentos (espacio_id, nombre, version, fuente, datos, texto, vigente, cargado_en, escrito)
  select p_destino, x.nombre, x.version, x.fuente, x.datos, x.texto, x.vigente, x.cargado_en, x.escrito from ref.documentos x where x.espacio_id = p_origen;
  insert into ref.comites (id, fecha, titulo, fichero_id, espacio_id)
  select (v_com->>x.id::text)::uuid, x.fecha, x.titulo, x.fichero_id, p_destino from ref.comites x where x.espacio_id = p_origen;
  insert into ref.cartera_modelo (comite_id, perfil, clase, peso, pagina)
  select (v_com->>x.comite_id::text)::uuid, x.perfil, x.clase, x.peso, x.pagina from ref.cartera_modelo x where v_com ? x.comite_id::text;

  -- Los almacenes de partida, en el orden en que se escribieron.
  for a in select * from plataforma.almacenes where de_partida order by esquema, tabla loop
    if a.clase = 'cajon' then
      v_cols := 'clave, doc, escrito, creado_en, cambiado_en' || case when a.dueno = 'persona_actual' then ', dueno' else '' end;
      execute format('insert into %I.%I (espacio_id, %s) select $2, %s from %I.%I where espacio_id = $1 order by orden',
                     a.esquema, a.tabla, v_cols, v_cols, a.esquema, a.tabla) using p_origen, p_destino;
    else
      execute format('insert into %I.%I (espacio_id, apunte, escrito, creado_en) select $2, apunte, escrito, creado_en from %I.%I where espacio_id = $1 order by n',
                     a.esquema, a.tabla, a.esquema, a.tabla) using p_origen, p_destino;
    end if;
  end loop;
end $$;
revoke all on function plataforma.copiar_espacio(uuid, uuid) from public;

-- Abrir un espacio de visitante: una copia de la plantilla que caduca. Lo puede pedir la web; el plazo y el máximo de
-- espacios vivos los acota la base (de 1 a 168 horas; como mucho 5.000 a la vez), los pida quien los pida.
create function plataforma.abrir_espacio_de_visitante(p_horas integer default 48, p_maximo integer default 300, out espacio uuid, out hasta timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_plantilla uuid := plataforma.plantilla();
  v_horas integer := least(greatest(coalesce(p_horas, 48), 1), 168);
  v_maximo integer := least(greatest(coalesce(p_maximo, 300), 1), 5000);
begin
  if v_plantilla is null then
    raise exception 'La base no tiene la plantilla de la demo.' using errcode = '55000';
  end if;
  -- Dos a la vez no pueden pasar los dos del máximo.
  perform pg_advisory_xact_lock(hashtextextended('plataforma.abrir_espacio_de_visitante', 0));
  if (select count(*) from plataforma.espacios e where e.clase = 'demo' and e.caduca_en > now()) >= v_maximo then
    raise exception 'Ahora mismo hay demasiados espacios de prueba abiertos.' using errcode = '54000';
  end if;
  insert into plataforma.espacios as e (clase, nombre, plantilla_id, caduca_en)
  values ('demo', 'Visita', v_plantilla, now() + make_interval(hours => v_horas))
  returning e.id, e.caduca_en into espacio, hasta;
  perform plataforma.copiar_espacio(v_plantilla, espacio);
end $$;
revoke all on function plataforma.abrir_espacio_de_visitante(integer, integer) from public;
grant execute on function plataforma.abrir_espacio_de_visitante(integer, integer) to faro_app;

-- Hasta cuándo vale un espacio: null si no existe o ha caducado; 'infinity' si no caduca (una plantilla, una entidad).
create function plataforma.espacio_vivo(p_espacio uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select coalesce(e.caduca_en, 'infinity'::timestamptz) from plataforma.espacios e
   where e.id = p_espacio and (e.caduca_en is null or e.caduca_en > now())
$$;
revoke all on function plataforma.espacio_vivo(uuid) from public;
grant execute on function plataforma.espacio_vivo(uuid) to faro_app;

-- Caducar espacios: además de las rutas de Storage, las huellas de los ficheros que ya no conoce nadie, para borrar sus
-- originales donde estén (una carpeta en local, Storage en la nube).
create or replace function public.faro_caducar_espacios(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_espacios integer;
  v_rutas jsonb;
  v_huellas jsonb;
begin
  delete from plataforma.espacios e where e.clase = 'demo' and e.caduca_en <= coalesce((p->>'ahora')::timestamptz, now());
  get diagnostics v_espacios = row_count;
  with huerfanos as (
    delete from bronze.ficheros f where not exists (select 1 from bronze.espacio_ficheros ef where ef.fichero_id = f.id)
    returning f.ruta_storage, f.sha256)
  select coalesce(jsonb_agg(ruta_storage) filter (where ruta_storage is not null), '[]'::jsonb), coalesce(jsonb_agg(sha256), '[]'::jsonb)
    into v_rutas, v_huellas from huerfanos;
  return jsonb_build_object('espacios', v_espacios, 'rutas', v_rutas, 'huellas', v_huellas);
end $$;

select plataforma.politicas_de_una_vez();

commit;
