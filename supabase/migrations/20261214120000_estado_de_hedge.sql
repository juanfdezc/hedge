-- Hedge · lo que pasa al usarlo (docs/plataforma.md §5): cada almacén de la fase 1, en su tabla.
--
-- Casi todos son cajones (documentos con clave) o diarios (solo se añade): la misma forma que tienen en el código
-- (src/almacen). Cada uno dice de quién es cada documento y quién lo lee, y eso lo cumple la base:
--   · plataforma.ve_a(dueno): su dueño, su gestora, cumplimiento y el sistema.
--   · plataforma.es_mio(dueno): solo su dueño (y el sistema).
-- Las reglas de negocio que bajan aquí: los objetivos y los vigías de un cliente no los lee su gestora; las notas de
-- una gestora solo las lee ella; el registro de cumplimiento solo se añade y solo lo lee cumplimiento.

-- Los interruptores de la gestora (src/plataforma/controles.ts). La clave es el alias del cliente, o '*' para la pausa general.
select plataforma.crear_cajon('sec', 'controles',
  p_dueno   => $$nullif(clave, '*')$$,
  p_lee     => $$dueno is null or plataforma.ve_a(dueno)$$,
  p_escribe => $$plataforma.papel_actual() in ('gestor', 'sistema') and (dueno is null or plataforma.ve_a(dueno))$$,
  p_comentario => 'Los interruptores de la gestora por cliente (proponer, fiscalidad, eventos, pausa) y la pausa general (*).');

-- Las conversaciones (src/plataforma/conversaciones.ts). De quien la tiene: ni su gestora ni cumplimiento la leen.
select plataforma.crear_cajon('agent', 'conversaciones',
  p_dueno => 'persona_actual',
  p_lee   => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'Cada conversación, entera: mensajes, evidencias, lo ofrecido y la cesión (una pregunta a la vez).');

-- Los turnos: el recibo de cada respuesta y su pregunta (src/plataforma/turnos.ts). La clave es la huella del recibo.
select plataforma.crear_cajon('agent', 'turnos',
  p_dueno   => $$coalesce(doc->'recibo'->'quien'->>'cliente', doc->'recibo'->'quien'->>'gestor')$$,
  p_lee     => $$plataforma.ve_a(dueno)$$,
  p_escribe => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'El recibo de cada respuesta, para repetir la cuenta. Lo lee quien preguntó y, si es un cliente, su gestora.');

-- El registro de cumplimiento (src/agente/cumplimiento.ts): encadenado, solo se añade.
select plataforma.crear_diario('agent', 'cumplimiento',
  p_lee      => $$plataforma.papel_actual() in ('cumplimiento', 'sistema')$$,
  p_columnas => '{"tipo": "apunte->>''tipo''", "posicion": "apunte->>''n''", "huella": "apunte->>''huella''"}',
  p_comentario => 'Cada respuesta de Hedge, cada vez que cumplimiento mira y cada cosa compartida. Cada apunte lleva la huella del anterior.');
-- Dos apuntes no pueden ocupar el mismo sitio de la cadena, pase lo que pase con los cerrojos.
create unique index cumplimiento_posicion on agent.cumplimiento (espacio_id, posicion);

-- Los hilos cliente ↔ gestora (src/herramientas/hilos.ts): propuestas, consultas, citas, avisos y respuestas compartidas.
select plataforma.crear_cajon('agent', 'hilos',
  p_dueno    => $$doc->>'cliente'$$,
  p_lee      => $$plataforma.ve_a(dueno)$$,
  p_columnas => '{"tipo": "doc->>''tipo''", "estado": "doc->>''estado''"}',
  p_comentario => 'Lo que el cliente y su gestora se dicen a través de Hedge, con cada paso en su historial (MiFID II). Hedge no ejecuta.');

-- La memoria con propósito (src/herramientas/memoria.ts) ---------------------------
-- Los objetivos y los vigías son del cliente: su gestora no los ve por ninguna puerta (decisiones 70 y 73).
select plataforma.crear_cajon('agent', 'objetivos',
  p_dueno => $$doc->>'cliente'$$,
  p_lee   => $$plataforma.papel_actual() in ('cliente', 'sistema') and plataforma.ve_a(dueno)$$,
  p_comentario => 'Lo que el cliente quiere conseguir con su dinero. Solo suyo: ni su gestora ni cumplimiento lo leen.');
select plataforma.crear_cajon('agent', 'vigias',
  p_dueno => $$doc->>'cliente'$$,
  p_lee   => $$plataforma.papel_actual() in ('cliente', 'sistema') and plataforma.ve_a(dueno)$$,
  p_comentario => 'Los avisos que el cliente le pide a Hedge. Solo suyos.');
-- Lo que la gestora prometió: lo ven los dos; lo apunta y lo cierra ella.
select plataforma.crear_cajon('agent', 'compromisos',
  p_dueno    => $$doc->>'cliente'$$,
  p_lee      => $$plataforma.ve_a(dueno)$$,
  p_escribe  => $$plataforma.papel_actual() in ('gestor', 'sistema') and plataforma.ve_a(dueno)$$,
  p_columnas => '{"gestor": "doc->>''gestor''"}',
  p_comentario => 'Lo que la gestora le prometió a un cliente, con su fecha. El extracto puede darlo por hecho.');
-- Las notas de la gestora sobre un cliente: solo las lee quien las escribió.
select plataforma.crear_cajon('agent', 'notas',
  p_dueno    => $$doc->>'gestor'$$,
  p_lee      => $$plataforma.papel_actual() in ('gestor', 'sistema') and plataforma.es_mio(dueno)$$,
  p_columnas => '{"cliente": "doc->>''cliente''"}',
  p_comentario => 'Notas privadas de una gestora sobre un cliente. Ni el cliente ni cumplimiento las leen.');

-- Las dudas (src/herramientas/dudas.ts): qué palabra le costó a un cliente, sin el texto de lo que dijo.
select plataforma.crear_diario('agent', 'dudas',
  p_dueno => $$apunte->>'cliente'$$,
  p_lee   => $$plataforma.ve_a(dueno)$$,
  p_anade => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'Qué términos le han costado a cada cliente. La gestora ve las de sus clientes.');

-- Lo nuevo que llegó de la entidad para un cliente (un extracto, lo que confirma).
select plataforma.crear_diario('agent', 'novedades',
  p_dueno => $$apunte->>'alias'$$,
  p_lee   => $$plataforma.ve_a(dueno)$$,
  p_anade => $$plataforma.papel_actual() = 'sistema'$$,
  p_comentario => 'Lo que ha llegado de la entidad para cada cliente, para «Mientras no mirabas».');

-- Cuándo vino por última vez cada persona (src/plataforma/visitas.ts). La clave es su alias.
select plataforma.crear_cajon('agent', 'visitas',
  p_dueno => 'clave',
  p_lee   => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'La última visita de cada persona y sus sesiones, para saber qué es nuevo.');

-- Las actas de reunión (src/herramientas/acta.ts): la misma hoja para los dos.
select plataforma.crear_cajon('agent', 'actas',
  p_dueno    => $$doc->>'cliente'$$,
  p_lee      => $$plataforma.ve_a(dueno)$$,
  p_columnas => '{"gestor": "doc->>''gestor''"}',
  p_comentario => 'El acta de cada reunión, con su huella. La ven igual el cliente y su gestora.');

-- Lo que alguien sube al chat (src/herramientas/subidos.ts). La clave es dueño/id. Cada uno, lo suyo.
select plataforma.crear_cajon('agent', 'fondos_subidos',
  p_dueno => $$doc->>'dueno'$$,
  p_lee   => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'Las fichas de fondos que alguien ha subido, ya leídas. Solo las ve quien las subió.');
select plataforma.crear_cajon('agent', 'propuestas_subidas',
  p_dueno => $$doc->>'dueno'$$,
  p_lee   => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'Las propuestas del banco que un cliente ha subido para «Antes de firmar». Solo suyas.');

-- Lo que Hedge aprende a contestar sin modelo (src/agente/aprendidas.ts y escritas.ts). De todo el espacio:
-- se aprende con las preguntas de cualquiera y lo aprueba la gestora en la pantalla de Fuentes.
select plataforma.crear_cajon('agent', 'frases',
  p_columnas => '{"estado": "doc->>''estado''"}',
  p_comentario => 'Preguntas escritas con otras palabras que un modelo pequeño llevó a una respuesta fija. La clave es para|frase.');
select plataforma.crear_cajon('agent', 'escritas',
  p_columnas => '{"estado": "doc->>''estado''"}',
  p_comentario => 'Respuestas del modelo que se repiten, escritas como fijas. La clave es para|frase.');

-- Las respuestas compartidas por enlace (src/agente/sello.ts). La clave es el secreto del enlace.
select plataforma.crear_cajon('agent', 'compartidas',
  p_dueno => $$doc->>'cliente'$$,
  p_lee   => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'Las respuestas que un cliente ha compartido por enlace. Quien tiene el enlace la abre con plataforma.abrir_compartida.');
create index compartidas_clave on agent.compartidas (clave);

-- Abrir un enlace compartido: quien lo abre no tiene sesión ni sabe de qué espacio es. Solo con el secreto entero.
create function plataforma.abrir_compartida(p_id text, out espacio_id uuid, out doc jsonb)
language sql stable security definer set search_path = '' as $$
  select c.espacio_id, c.doc
    from agent.compartidas c join plataforma.espacios e on e.id = c.espacio_id
   where c.clave = p_id and p_id ~ '^[A-Za-z0-9_-]{22}$' and (e.caduca_en is null or e.caduca_en > now())
   limit 1
$$;
revoke all on function plataforma.abrir_compartida(text) from public;
grant execute on function plataforma.abrir_compartida(text) to faro_app;

-- El lunes de la gestora (src/lunes). La clave es gestora-lunes de esa semana.
select plataforma.crear_cajon('agent', 'lunes',
  p_dueno => $$doc->>'gestor'$$,
  p_lee   => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'Lo que Hedge deja preparado a cada gestora para su semana. Solo suyo.');

-- El acta de un asistente por MCP (src/mcp/acta.ts): qué pidió y qué le contestó Hedge, sin texto ni datos.
select plataforma.crear_diario('agent', 'mcp_actas',
  p_dueno    => $$apunte->>'cliente'$$,
  p_lee      => $$plataforma.papel_actual() in ('cumplimiento', 'sistema')$$,
  p_anade    => $$plataforma.es_mio(dueno)$$,
  p_columnas => '{"sesion": "apunte->>''sesion''"}',
  p_comentario => 'Cómo trabaja cada asistente conectado por MCP, para calificarlo. Sin texto ni datos del cliente.');

-- Lo que un asistente por MCP ha consultado en una conversación (src/mcp/servidor.ts): las cifras y los datos que
-- devolvieron las herramientas, para que comprobar_cifras audite contra ellas sin guardar nada en la memoria del proceso.
select plataforma.crear_cajon('agent', 'mcp_evidencias',
  p_dueno => 'persona_actual',
  p_lee   => $$plataforma.es_mio(dueno)$$,
  p_comentario => 'Las evidencias de cada conversación por MCP. La clave la da el asistente; solo las lee quien las creó.');

-- Sembrar un cajón ------------------------------------------------------------------
-- Pone documentos en un cajón de un espacio (la memoria de partida de la demo, las actas). Solo el servicio.
-- p: {espacio?, almacen: 'agent.objetivos', documentos: [{clave, doc}]}. No vale para lo que es de quien lo crea.
create function public.faro_poner_en_cajon(p jsonb) returns integer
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
    insert into %I.%I (espacio_id, clave, doc)
    select $1, d->>'clave', d->'doc' from jsonb_array_elements($2) d
    on conflict (espacio_id, clave) do update set doc = excluded.doc, cambiado_en = now()$f$, v_a.esquema, v_a.tabla)
    using v_espacio, coalesce(p->'documentos', '[]'::jsonb);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.faro_poner_en_cajon(jsonb) from public, anon, authenticated;
grant execute on function public.faro_poner_en_cajon(jsonb) to service_role;

-- Caducar espacios -------------------------------------------------------------------
-- Borra los espacios de visitante que han caducado, con todo lo suyo (cada tabla cuelga de su espacio), y los ficheros
-- que ya no conoce ningún espacio. Devuelve cuántos espacios borró y las rutas de Storage que hay que borrar después.
-- Solo el servicio de trabajos (service_role). Nunca toca una plantilla ni una entidad.
create function public.faro_caducar_espacios(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_espacios integer;
  v_rutas jsonb;
begin
  delete from plataforma.espacios e where e.clase = 'demo' and e.caduca_en <= coalesce((p->>'ahora')::timestamptz, now());
  get diagnostics v_espacios = row_count;
  with huerfanos as (
    delete from bronze.ficheros f where not exists (select 1 from bronze.espacio_ficheros ef where ef.fichero_id = f.id)
    returning f.ruta_storage)
  select coalesce(jsonb_agg(ruta_storage) filter (where ruta_storage is not null), '[]'::jsonb) into v_rutas from huerfanos;
  return jsonb_build_object('espacios', v_espacios, 'rutas', v_rutas);
end $$;
revoke all on function public.faro_caducar_espacios(jsonb) from public, anon, authenticated;
grant execute on function public.faro_caducar_espacios(jsonb) to service_role;

-- Las dos tablas de agent de la primera migración (trazas y propuestas) no se usan: las sustituyen agent.turnos y
-- agent.hilos. Se quedan como están, sin acceso para faro_app.
comment on table agent.trazas is 'No se usa: la sustituye agent.turnos.';
comment on table agent.propuestas is 'No se usa: la sustituye agent.hilos.';

revoke all on schema agent, sec, ref, bronze, silver, gold from anon, authenticated;
