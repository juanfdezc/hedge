-- Hedge · los datos del banco, por espacio (docs/plataforma.md §5 y §6)
--
-- Las capas de siempre (bronze, silver, ref, sec, gold) ganan el espacio. Lo que ya hubiera cargado pasa a la
-- plantilla: esta migración no borra ninguna fila.
--   · sec.personas: quién es quién en un espacio (cliente, gestora, cumplimiento) y de qué gestora es cada cliente.
--   · Los movimientos cuelgan de un EXTRACTO: uno nuevo no pisa el anterior, y uno solo es el vigente de cada cartera.
--   · Los ficheros (bronze) se guardan una vez, por su huella; bronze.espacio_ficheros dice qué espacio conoce cuál.
--   · ref: lo público no lleva espacio (lo lee cualquiera); lo de la entidad y lo aprendido, sí.
-- faro_app solo LEE estas capas, y solo lo que la persona que ha entrado puede ver. Escribir (dar de alta un cliente,
-- cargar un extracto) lo hacen las funciones del final, que solo ejecuta el servicio de ingesta (service_role).

-- ¿Puede quien ha entrado ver lo de esta persona? Un cliente, lo suyo; una gestora, lo suyo y lo de sus clientes;
-- cumplimiento y el sistema, lo del espacio. Sin papel, nada.
create function plataforma.ve_a(p_alias text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_papel text := plataforma.papel_actual();
  v_yo text := plataforma.persona_actual();
begin
  if v_papel in ('sistema', 'cumplimiento') then return true; end if;
  if p_alias is null or v_yo is null then return false; end if;
  if v_papel = 'cliente' then return p_alias = v_yo; end if;
  if v_papel = 'gestor' then
    return p_alias = v_yo or exists (
      select 1 from sec.personas p where p.espacio_id = plataforma.espacio_actual() and p.clave = p_alias and p.gestor = v_yo);
  end if;
  return false;
end $$;

-- Las personas de un espacio (src/plataforma/personas.ts) ----------------------
-- Un cliente se ve a sí mismo y a quien no es cliente (su gestora); una gestora, a sus clientes; el alta, solo el sistema.
select plataforma.crear_cajon('sec', 'personas',
  p_lee      => $$plataforma.papel_actual() in ('sistema', 'cumplimiento') or rol <> 'cliente' or plataforma.ve_a(clave)$$,
  p_escribe  => $$plataforma.papel_actual() = 'sistema'$$,
  p_columnas => '{"rol": "doc->>''rol''", "gestor": "doc->>''gestor''"}',
  p_comentario => 'Quién es quién en un espacio. La clave es el alias; doc: {alias, rol, nombre, iniciales, detalle, gestor?}.');
alter table sec.personas add constraint personas_rol check (rol in ('cliente', 'gestor', 'cumplimiento'));
create index personas_gestor on sec.personas (espacio_id, gestor) where gestor is not null;

-- ¿Es de quien ha entrado? (Lo que solo ve su dueño: una conversación, lo que ha subido, sus avisos.)
create function plataforma.es_mio(p_alias text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(plataforma.papel_actual() = 'sistema'
    or (plataforma.papel_actual() in ('cliente', 'gestor', 'cumplimiento') and p_alias = plataforma.persona_actual()), false)
$$;

-- Entrar a un espacio como una persona, para esta transacción. El papel no lo elige quien llama: lo dice el espacio.
create function plataforma.entrar(p_espacio uuid, p_persona text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text;
begin
  if not exists (select 1 from plataforma.espacios e where e.id = p_espacio and (e.caduca_en is null or e.caduca_en > now())) then
    raise exception 'Ese espacio no existe o ha caducado.' using errcode = '42501';
  end if;
  select p.rol into v_rol from sec.personas p where p.espacio_id = p_espacio and p.clave = p_persona;
  if v_rol is null then
    raise exception 'Esa persona no está en este espacio.' using errcode = '42501';
  end if;
  perform set_config('faro.espacio', p_espacio::text, true);
  perform set_config('faro.persona', p_persona, true);
  perform set_config('faro.papel', v_rol, true);
  return v_rol;
end $$;

-- Entrar como el sistema: una página sin sesión (la lista de personas para entrar) o un trabajo dentro de un espacio.
create function plataforma.entrar_sistema(p_espacio uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from plataforma.espacios e where e.id = p_espacio and (e.caduca_en is null or e.caduca_en > now())) then
    raise exception 'Ese espacio no existe o ha caducado.' using errcode = '42501';
  end if;
  perform set_config('faro.espacio', p_espacio::text, true);
  perform set_config('faro.persona', '', true);
  perform set_config('faro.papel', 'sistema', true);
end $$;

revoke all on function plataforma.ve_a(text), plataforma.es_mio(text), plataforma.entrar(uuid, text), plataforma.entrar_sistema(uuid) from public;
grant execute on function plataforma.ve_a(text), plataforma.es_mio(text), plataforma.entrar(uuid, text), plataforma.entrar_sistema(uuid) to faro_app;
grant execute on function plataforma.espacio_actual(), plataforma.persona_actual(), plataforma.papel_actual() to faro_app;

-- La plantilla, para lo que ya hubiera cargado.
create function plataforma.plantilla() returns uuid
language sql stable set search_path = '' as
$$ select id from plataforma.espacios where clase = 'plantilla' order by creado_en limit 1 $$;

-- sec: clientes y carteras -----------------------------------------------------
alter table sec.clientes add column espacio_id uuid references plataforma.espacios(id) on delete cascade;
update sec.clientes set espacio_id = plataforma.plantilla() where espacio_id is null;
alter table sec.clientes alter column espacio_id set not null;
alter table sec.clientes drop constraint if exists clientes_alias_key;
alter table sec.clientes add constraint clientes_espacio_alias unique (espacio_id, alias);
alter table sec.clientes add column canal text not null default 'banca_privada' check (canal in ('banca_privada', 'por_su_cuenta'));
alter table sec.clientes add column perdidas_anteriores jsonb not null default '[]'::jsonb;  -- [{ejercicio, bloque, importe, fuente}] (LIRPF 49)
alter table sec.clientes alter column nombre drop not null;
alter table sec.clientes alter column entidad drop not null;
comment on column sec.clientes.nombre is 'No se usa: el nombre de una persona está en sec.personas. Al modelo solo le llega el alias.';
comment on column sec.clientes.gestor is 'No se usa: de qué gestora es cada cliente lo dice sec.personas.';

alter table sec.carteras add column espacio_id uuid references plataforma.espacios(id) on delete cascade;
alter table sec.carteras add column clave text;      -- el id con el que la nombra el código: 'lucia', 'b-asesorada'
alter table sec.carteras add column cliente text;    -- el alias de su cliente (para las políticas, sin cruzar tablas)
alter table sec.carteras add column entidad text;    -- en qué entidad está
alter table sec.carteras add column externa boolean not null default false;  -- de otra entidad: siempre no asesorada, y la gestora no la ve
update sec.carteras k set espacio_id = c.espacio_id, cliente = c.alias, clave = coalesce(k.clave, k.id::text)
  from sec.clientes c where c.id = k.cliente_id;
alter table sec.carteras alter column espacio_id set not null;
alter table sec.carteras alter column clave set not null;
alter table sec.carteras alter column cliente set not null;
alter table sec.carteras add constraint carteras_espacio_clave unique (espacio_id, clave);
alter table sec.carteras add constraint carteras_externa_no_asesorada check (not externa or servicio = 'no_asesorada');
create index carteras_cliente on sec.carteras (espacio_id, cliente);

create policy lee on sec.clientes for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.ve_a(alias));
-- Lo que un cliente tiene en otra entidad es suyo: ni su gestora ni cumplimiento lo ven (AGENTS.md, regla 4).
create policy lee on sec.carteras for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and plataforma.ve_a(cliente)
         and (not externa or plataforma.papel_actual() in ('cliente', 'sistema')));
grant usage on schema sec to faro_app;
grant select on sec.clientes, sec.carteras to faro_app;

-- bronze: los ficheros, una vez; qué espacio conoce cuál -----------------------
alter table bronze.ficheros drop constraint if exists ficheros_categoria_check;
alter table bronze.ficheros add constraint ficheros_categoria_check
  check (categoria in ('movimientos', 'informe_cliente', 'estrategia', 'fondo', 'propuesta', 'referencia'));

create table bronze.espacio_ficheros (
  espacio_id  uuid not null references plataforma.espacios(id) on delete cascade,
  fichero_id  uuid not null references bronze.ficheros(id),
  nombre      text not null,                 -- como lo cita una fuente («Movimientos de la cartera.xlsx»)
  dueno       text,                          -- de qué persona es; null: de la entidad (un informe de estrategia)
  externo     boolean not null default false,-- de otra entidad: la gestora no lo abre
  origen      text not null,                 -- quién lo trajo: 'siembra', 'carpeta', 'subida'
  recibido_en timestamptz not null default now(),
  primary key (espacio_id, fichero_id),
  unique (espacio_id, nombre)
);
create index espacio_ficheros_fichero on bronze.espacio_ficheros (fichero_id);
insert into bronze.espacio_ficheros (espacio_id, fichero_id, nombre, origen)
  select plataforma.plantilla(), f.id, f.nombre, f.origen from bronze.ficheros f;
alter table bronze.espacio_ficheros enable row level security;
create policy lee on bronze.espacio_ficheros for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and (dueno is null or plataforma.ve_a(dueno))
         and (not externo or plataforma.papel_actual() in ('cliente', 'sistema')));
-- Un fichero, sus filas y sus páginas se ven si el espacio lo conoce (y la persona puede verlo).
create policy lee on bronze.ficheros for select to faro_app
  using (exists (select 1 from bronze.espacio_ficheros ef where ef.fichero_id = ficheros.id));
create policy lee on bronze.filas_excel for select to faro_app
  using (exists (select 1 from bronze.espacio_ficheros ef where ef.fichero_id = filas_excel.fichero_id));
create policy lee on bronze.paginas_pdf for select to faro_app
  using (exists (select 1 from bronze.espacio_ficheros ef where ef.fichero_id = paginas_pdf.fichero_id));
grant usage on schema bronze to faro_app;
grant select on bronze.ficheros, bronze.espacio_ficheros, bronze.filas_excel, bronze.paginas_pdf to faro_app;

-- silver: extractos y movimientos ----------------------------------------------
create table silver.extractos (
  id             uuid primary key default gen_random_uuid(),
  espacio_id     uuid not null references plataforma.espacios(id) on delete cascade,
  cartera_id     uuid not null references sec.carteras(id) on delete cascade,
  fichero_id     uuid not null references bronze.ficheros(id),
  vigente        boolean not null default true,
  formato        jsonb,                      -- cómo se leyó (columnas, hoja, orden de fechas), si no fue con el diccionario
  version_lector text,
  recibido_en    timestamptz not null default now(),
  unique (cartera_id, fichero_id)
);
create unique index extractos_vigente on silver.extractos (cartera_id) where vigente;
create index extractos_espacio on silver.extractos (espacio_id);
comment on table silver.extractos is
  'Cada extracto que llega de una cartera. Uno nuevo no borra el anterior: pasa a ser el vigente. Así una respuesta antigua se puede repetir con los datos que tenía.';

alter table silver.movimientos add column extracto_id uuid references silver.extractos(id) on delete cascade;
alter table silver.movimientos add column espacio_id uuid references plataforma.espacios(id) on delete cascade;
insert into silver.extractos (espacio_id, cartera_id, fichero_id)
  select distinct k.espacio_id, m.cartera_id, m.fichero_id from silver.movimientos m join sec.carteras k on k.id = m.cartera_id;
update silver.movimientos m set extracto_id = e.id, espacio_id = e.espacio_id
  from silver.extractos e where e.cartera_id = m.cartera_id and e.fichero_id = m.fichero_id;
alter table silver.movimientos alter column extracto_id set not null;
alter table silver.movimientos alter column espacio_id set not null;
alter table silver.movimientos drop constraint if exists movimientos_pkey;
alter table silver.movimientos add primary key (extracto_id, fila);
-- Un producto de un movimiento puede ser de un espacio (un ISIN que solo conoce ese visitante): ya no apunta al catálogo.
alter table silver.movimientos drop constraint if exists movimientos_isin_fkey;
-- Los mismos tipos que TipoMovimiento en src/motor/tipos.ts.
alter table silver.movimientos drop constraint if exists movimientos_tipo_check;
alter table silver.movimientos drop constraint if exists movimientos_check;
alter table silver.movimientos add constraint movimientos_tipo_check check (tipo in (
  'Ingreso', 'Retirada', 'Compra', 'Venta', 'Traspaso salida', 'Traspaso entrada',
  'Dividendo', 'Cupón', 'Interés', 'Comisión', 'Desdoblamiento', 'Posición inicial'));
-- El efectivo nunca lleva ISIN. Intereses y comisiones pueden ser de la cuenta o de un producto. El resto, siempre de un producto.
alter table silver.movimientos add constraint movimientos_isin_check check (
  case when tipo in ('Ingreso', 'Retirada') then isin is null
       when tipo in ('Interés', 'Comisión') then true
       else isin is not null end);
-- Las cifras, exactas como vienen en el fichero: el motor redondea solo al mostrar (AGENTS.md, regla 3).
alter table silver.movimientos
  alter column participaciones type numeric, alter column precio type numeric,
  alter column importe type numeric, alter column comision type numeric, alter column retencion type numeric;
create index movimientos_espacio on silver.movimientos (espacio_id);
comment on column silver.movimientos.importe is
  'En euros y sin signo. En dividendos, cupones e intereses, el bruto (antes de retención). En un desdoblamiento, 0.';

alter table silver.valoraciones add column espacio_id uuid references plataforma.espacios(id) on delete cascade;
update silver.valoraciones v set espacio_id = k.espacio_id from sec.carteras k where k.id = v.cartera_id;
alter table silver.valoraciones alter column espacio_id set not null;
alter table silver.valoraciones alter column valor type numeric, alter column rent_anio_pct type numeric;

-- Lo que un lector saca de un PDF (posiciones, secciones, detalle, calendario, una ficha de fondo, una propuesta),
-- con la versión del lector: si el lector cambia, se vuelve a leer.
create table silver.derivados (
  id             uuid primary key default gen_random_uuid(),
  espacio_id     uuid not null references plataforma.espacios(id) on delete cascade,
  fichero_id     uuid not null references bronze.ficheros(id),
  cartera_id     uuid references sec.carteras(id) on delete cascade,  -- null: no es de una cartera (un calendario, una ficha)
  clase          text not null check (clase in ('valoracion', 'secciones', 'calendario', 'fondo', 'propuesta')),
  version_lector text not null,
  datos          jsonb not null,
  creado_en      timestamptz not null default now()
);
create unique index derivados_uno on silver.derivados (espacio_id, fichero_id, clase, coalesce(cartera_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table silver.derivados enable row level security;

-- Se ve lo de una cartera que se puede ver (la política de sec.carteras decide: espacio, cliente y otra entidad).
create policy lee on silver.extractos for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and exists (select 1 from sec.carteras k where k.id = cartera_id));
create policy lee on silver.movimientos for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and exists (select 1 from sec.carteras k where k.id = cartera_id));
create policy lee on silver.valoraciones for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and exists (select 1 from sec.carteras k where k.id = cartera_id));
create policy lee on silver.derivados for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual())
         and exists (select 1 from bronze.espacio_ficheros ef where ef.fichero_id = derivados.fichero_id)
         and (cartera_id is null or exists (select 1 from sec.carteras k where k.id = cartera_id)));
alter table silver.extractos enable row level security;
grant usage on schema silver to faro_app;
grant select on silver.extractos, silver.movimientos, silver.valoraciones, silver.derivados to faro_app;

-- gold: la foto del motor --------------------------------------------------------
alter table gold.instantaneas add column espacio_id uuid references plataforma.espacios(id) on delete cascade;
update gold.instantaneas g set espacio_id = k.espacio_id from sec.carteras k where k.id = g.cartera_id;
alter table gold.instantaneas alter column espacio_id set not null;
alter table gold.instantaneas add column extracto_id uuid references silver.extractos(id) on delete cascade;  -- con qué extracto se calculó
create policy lee on gold.instantaneas for select to faro_app
  using (espacio_id = (select plataforma.espacio_actual()) and exists (select 1 from sec.carteras k where k.id = cartera_id));
grant usage on schema gold to faro_app;
grant select on gold.instantaneas to faro_app;

-- ref: lo público, sin espacio; lo de la entidad y lo aprendido, con él ----------
alter table ref.productos add column id uuid not null default gen_random_uuid();
alter table ref.productos add column espacio_id uuid references plataforma.espacios(id) on delete cascade;  -- null: del catálogo público
alter table ref.productos drop constraint if exists productos_pkey;
alter table ref.productos add primary key (id);
create unique index productos_publicos on ref.productos (isin) where espacio_id is null;
create unique index productos_de_espacio on ref.productos (espacio_id, isin) where espacio_id is not null;
comment on table ref.productos is
  'El catálogo. Sin espacio: público. Con espacio: un ISIN que llegó en un fichero de ese espacio (clasificacion_supuesta hasta que alguien lo confirme).';

alter table ref.comites add column espacio_id uuid references plataforma.espacios(id) on delete cascade;
update ref.comites set espacio_id = plataforma.plantilla();

-- Los documentos de referencia que el código lee enteros (calendario, comité, cartera modelo, IPC, tipos de cambio…),
-- versionados y con su fuente. Uno vigente por nombre.
create table ref.documentos (
  id         uuid primary key default gen_random_uuid(),
  espacio_id uuid references plataforma.espacios(id) on delete cascade,  -- null: público (INE, BCE, la ley)
  nombre     text not null check (nombre ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  version    text not null,                  -- la huella del contenido
  fuente     text,
  datos      jsonb,                          -- un JSON…
  texto      text,                           -- …o un CSV, tal cual
  vigente    boolean not null default true,
  cargado_en timestamptz not null default now(),
  check ((datos is null) <> (texto is null))
);
create unique index documentos_vigente on ref.documentos (coalesce(espacio_id, '00000000-0000-0000-0000-000000000000'::uuid), nombre) where vigente;
create unique index documentos_version on ref.documentos (coalesce(espacio_id, '00000000-0000-0000-0000-000000000000'::uuid), nombre, version);
alter table ref.documentos enable row level security;

create policy lee on ref.productos for select to faro_app using (espacio_id is null or espacio_id = (select plataforma.espacio_actual()));
create policy lee on ref.documentos for select to faro_app using (espacio_id is null or espacio_id = (select plataforma.espacio_actual()));
create policy lee on ref.comites for select to faro_app using (espacio_id is null or espacio_id = (select plataforma.espacio_actual()));
create policy lee on ref.cartera_modelo for select to faro_app using (exists (select 1 from ref.comites c where c.id = comite_id));
create policy lee on ref.tramos_ahorro for select to faro_app using (true);  -- la ley es de todos
grant usage on schema ref to faro_app;
grant select on ref.productos, ref.documentos, ref.comites, ref.cartera_modelo, ref.tramos_ahorro to faro_app;

-- Lo aprendido al leer ficheros es del espacio: lo que aprende un visitante no cambia cómo se lee el fichero de otro.
select plataforma.crear_cajon('ref', 'formatos',
  p_escribe => $$plataforma.papel_actual() in ('sistema', 'gestor')$$,
  p_comentario => 'Formatos de extracto aprendidos (src/ingesta/mapeo-asistido.ts). La clave es la huella de la cabecera.');
select plataforma.crear_cajon('ref', 'empresas_aprendidas',
  p_escribe => $$plataforma.papel_actual() in ('sistema', 'gestor')$$,
  p_comentario => 'Qué empresa es cada nombre (src/herramientas/empresas.ts). La clave es el nombre normalizado.');

-- La puerta de la ingesta ---------------------------------------------------------
-- Funciones public.faro_*(p jsonb): las llama el servicio de ingesta con la clave de servicio (service_role), nunca
-- faro_app. Cada una escribe de una vez. Todas admiten p.espacio; si no viene, es la plantilla.
drop function if exists public.faro_importar_extracto(jsonb);
drop function if exists public.faro_importar_pdf(jsonb);
drop function if exists public.faro_catalogo_productos();

create function plataforma.espacio_de(p jsonb) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  v uuid := coalesce(nullif(p->>'espacio', '')::uuid, plataforma.plantilla());
begin
  if not exists (select 1 from plataforma.espacios e where e.id = v) then
    raise exception 'El espacio % no existe.', v;
  end if;
  return v;
end $$;

-- Apunta un fichero (una vez, por su huella) y que este espacio lo conoce. Devuelve su id.
-- f: {nombre, tipo, categoria, sha256, bytes, origen, ruta_storage?, dueno?, externo?}
create function plataforma.poner_fichero(p_espacio uuid, f jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_fichero uuid;
begin
  insert into bronze.ficheros (nombre, tipo, categoria, sha256, bytes, origen, ruta_storage)
  values (f->>'nombre', f->>'tipo', f->>'categoria', f->>'sha256', (f->>'bytes')::integer, coalesce(f->>'origen', 'importador'), f->>'ruta_storage')
  on conflict (sha256) do update set ruta_storage = coalesce(bronze.ficheros.ruta_storage, excluded.ruta_storage)
  returning id into v_fichero;
  insert into bronze.espacio_ficheros (espacio_id, fichero_id, nombre, dueno, externo, origen)
  values (p_espacio, v_fichero, f->>'nombre', f->>'dueno', coalesce((f->>'externo')::boolean, false), coalesce(f->>'origen', 'importador'))
  on conflict (espacio_id, fichero_id) do update set dueno = excluded.dueno, externo = excluded.externo;
  return v_fichero;
end $$;

-- El catálogo que ve un espacio: el público y lo suyo. {isin: {nombre, tipo, cotiza, clase, clasificacion_supuesta}}
create function public.faro_catalogo_productos(p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(r.isin, jsonb_build_object(
    'nombre', r.nombre, 'tipo', r.tipo, 'cotiza', r.cotiza, 'clase', r.clase, 'clasificacion_supuesta', r.clasificacion_supuesta)), '{}'::jsonb)
  from (select distinct on (isin) * from ref.productos
         where espacio_id is null or espacio_id = plataforma.espacio_de(p)
         order by isin, espacio_id nulls first) r;
$$;

-- Da de alta (o pone al día) una persona. p: {espacio?, alias, rol, nombre, iniciales, detalle?, gestor?}
create function public.faro_poner_persona(p jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into sec.personas (espacio_id, clave, doc) values (plataforma.espacio_de(p), p->>'alias', p - 'espacio')
  on conflict (espacio_id, clave) do update set doc = excluded.doc, cambiado_en = now();
$$;

-- Da de alta (o pone al día) un cliente con sus carteras. Devuelve su id.
-- p: {espacio?, alias, perfil, perfil_escala?, canal?, perdidas_anteriores?,
--     carteras: [{clave, nombre, servicio, servicio_supuesto?, entidad?, externa?}]}
create function public.faro_poner_cliente(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_de(p);
  v_cliente uuid;
begin
  insert into sec.clientes (espacio_id, alias, perfil_riesgo, perfil_escala, canal, perdidas_anteriores)
  values (v_espacio, p->>'alias', p->>'perfil', p->>'perfil_escala', coalesce(p->>'canal', 'banca_privada'), coalesce(p->'perdidas_anteriores', '[]'::jsonb))
  on conflict (espacio_id, alias) do update
    set perfil_riesgo = excluded.perfil_riesgo, perfil_escala = excluded.perfil_escala, canal = excluded.canal,
        perdidas_anteriores = excluded.perdidas_anteriores
  returning id into v_cliente;

  insert into sec.carteras (espacio_id, cliente_id, cliente, clave, nombre, servicio, servicio_supuesto, entidad, externa)
  select v_espacio, v_cliente, p->>'alias', k.clave, k.nombre, k.servicio, coalesce(k.servicio_supuesto, false), k.entidad, coalesce(k.externa, false)
    from jsonb_to_recordset(coalesce(p->'carteras', '[]'::jsonb)) as k(clave text, nombre text, servicio text, servicio_supuesto boolean, entidad text, externa boolean)
  on conflict (espacio_id, clave) do update
    set nombre = excluded.nombre, servicio = excluded.servicio, servicio_supuesto = excluded.servicio_supuesto,
        entidad = excluded.entidad, externa = excluded.externa;
  return v_cliente;
end $$;

-- Carga un extracto. El anterior de esa cartera se queda; este pasa a ser el vigente.
-- p: {espacio?, fichero: {nombre, tipo, sha256, bytes, origen, ruta_storage?, dueno?, externo?},
--     cartera: «la clave de una cartera que ya existe»
--              | {clave?, nombre, servicio, servicio_supuesto} con cliente: {alias, nombre?, perfil_riesgo, gestor?, entidad?}
--                (la forma de `pnpm importar`: da de alta al cliente y su cartera si no están),
--     productos: [{isin, nombre, tipo, cotiza, clase, clasificacion_supuesta}], filas?: [{hoja, fila, datos}],
--     movimientos: [{fila, fecha, tipo, isin, producto, participaciones, precio, importe, comision, retencion}],
--     formato?, version_lector?, version_motor?, instantaneas?: [{tipo, datos}]}
create function public.faro_importar_extracto(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_de(p);
  v_alias text;
  v_clave text;
  v_cartera uuid;
  v_fichero uuid;
  v_extracto uuid;
  v_anterior uuid;
  v_movs integer;
begin
  if jsonb_typeof(p->'cartera') = 'object' then
    v_alias := p->'cliente'->>'alias';
    v_clave := coalesce(p->'cartera'->>'clave', v_alias);
    if not exists (select 1 from sec.clientes c where c.espacio_id = v_espacio and c.alias = v_alias) then
      -- Cliente nuevo. Uno que ya existe se usa tal cual: sus datos los cuida la entidad.
      perform public.faro_poner_cliente(jsonb_build_object('espacio', v_espacio, 'alias', v_alias, 'perfil', p->'cliente'->>'perfil_riesgo'));
      if p->'cliente'->>'nombre' is not null then
        insert into sec.personas (espacio_id, clave, doc)
        values (v_espacio, v_alias, jsonb_strip_nulls(jsonb_build_object(
          'alias', v_alias, 'rol', 'cliente', 'nombre', p->'cliente'->>'nombre',
          'iniciales', upper(left(p->'cliente'->>'nombre', 1)), 'detalle', '', 'gestor', p->'cliente'->>'gestor')))
        on conflict (espacio_id, clave) do nothing;
      end if;
    end if;
    insert into sec.carteras (espacio_id, cliente_id, cliente, clave, nombre, servicio, servicio_supuesto, entidad)
    select v_espacio, c.id, v_alias, v_clave, p->'cartera'->>'nombre', p->'cartera'->>'servicio',
           coalesce((p->'cartera'->>'servicio_supuesto')::boolean, false), p->'cliente'->>'entidad'
      from sec.clientes c where c.espacio_id = v_espacio and c.alias = v_alias
    on conflict (espacio_id, clave) do nothing;
  else
    v_clave := p->>'cartera';
  end if;

  select id into v_cartera from sec.carteras where espacio_id = v_espacio and clave = v_clave;
  if v_cartera is null then
    raise exception 'No existe la cartera «%» en ese espacio.', v_clave;
  end if;
  v_fichero := plataforma.poner_fichero(v_espacio, (p->'fichero') || jsonb_build_object('categoria', 'movimientos'));

  -- El mismo fichero para la misma cartera: no se duplica nada.
  select id into v_extracto from silver.extractos where cartera_id = v_cartera and fichero_id = v_fichero;
  if found then
    return jsonb_build_object('estado', 'duplicado', 'extracto_id', v_extracto, 'fichero_id', v_fichero, 'cartera_id', v_cartera);
  end if;

  insert into bronze.filas_excel (fichero_id, hoja, fila, datos)
  select v_fichero, f->>'hoja', (f->>'fila')::integer, f->'datos' from jsonb_array_elements(coalesce(p->'filas', '[]'::jsonb)) f
  on conflict (fichero_id, hoja, fila) do nothing;

  -- Productos que el catálogo no conoce: quedan en este espacio. Los que ya están (públicos o del espacio) no se tocan.
  insert into ref.productos (espacio_id, isin, nombre, tipo, cotiza, clase, clasificacion_supuesta)
  select v_espacio, x.isin, x.nombre, x.tipo, x.cotiza, x.clase, coalesce(x.clasificacion_supuesta, false)
    from jsonb_to_recordset(coalesce(p->'productos', '[]'::jsonb)) as x(isin text, nombre text, tipo text, cotiza boolean, clase text, clasificacion_supuesta boolean)
   where not exists (select 1 from ref.productos r where r.isin = x.isin and (r.espacio_id is null or r.espacio_id = v_espacio));

  select id into v_anterior from silver.extractos where cartera_id = v_cartera and vigente;
  update silver.extractos set vigente = false where cartera_id = v_cartera and vigente;
  insert into silver.extractos (espacio_id, cartera_id, fichero_id, formato, version_lector)
  values (v_espacio, v_cartera, v_fichero, p->'formato', p->>'version_lector')
  returning id into v_extracto;
  update sec.carteras set fichero_id = v_fichero where id = v_cartera;

  insert into silver.movimientos (espacio_id, extracto_id, cartera_id, fichero_id, fila, fecha, tipo, isin, producto, participaciones, precio, importe, comision, retencion)
  select v_espacio, v_extracto, v_cartera, v_fichero, x.fila, x.fecha, x.tipo, x.isin, x.producto, x.participaciones, x.precio, x.importe,
         coalesce(x.comision, 0), coalesce(x.retencion, 0)
    from jsonb_to_recordset(p->'movimientos') as x(fila integer, fecha date, tipo text, isin text, producto text,
         participaciones numeric, precio numeric, importe numeric, comision numeric, retencion numeric);
  get diagnostics v_movs = row_count;

  insert into gold.instantaneas (espacio_id, cartera_id, extracto_id, version_motor, tipo, datos)
  select v_espacio, v_cartera, v_extracto, p->>'version_motor', i->>'tipo', i->'datos'
    from jsonb_array_elements(coalesce(p->'instantaneas', '[]'::jsonb)) i;

  return jsonb_build_object('estado', case when v_anterior is null then 'nuevo' else 'actualizado' end, 'extracto_id', v_extracto,
                            'fichero_id', v_fichero, 'cartera_id', v_cartera, 'movimientos', v_movs, 'sustituye_a', v_anterior);
end $$;

-- Carga un PDF partido en páginas (las páginas, una vez por fichero) y, si trae, lo que un lector sacó de él.
-- p: {espacio?, fichero: {nombre, categoria, sha256, bytes, origen, ruta_storage?, dueno?, externo?}, paginas: [{pagina, texto}],
--     derivados?: [{clase, cartera?, version_lector, datos}], valoraciones?: [{cartera, fecha, valor, rent_anio_pct, pagina}]}
create function public.faro_importar_pdf(p jsonb) returns jsonb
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
    delete from silver.derivados d
     where d.espacio_id = v_espacio and d.fichero_id = v_fichero and d.clase = x->>'clase' and d.cartera_id is not distinct from v_cartera;
    insert into silver.derivados (espacio_id, fichero_id, cartera_id, clase, version_lector, datos)
    values (v_espacio, v_fichero, v_cartera, x->>'clase', x->>'version_lector', x->'datos');
  end loop;

  insert into silver.valoraciones (espacio_id, cartera_id, fecha, valor, rent_anio_pct, fichero_id, pagina)
  select v_espacio, k.id, v.fecha, v.valor, v.rent_anio_pct, v_fichero, v.pagina
    from jsonb_to_recordset(coalesce(p->'valoraciones', '[]'::jsonb)) as v(cartera text, fecha date, valor numeric, rent_anio_pct numeric, pagina integer)
    join sec.carteras k on k.espacio_id = v_espacio and k.clave = v.cartera
  on conflict (cartera_id, fecha) do update set valor = excluded.valor, rent_anio_pct = excluded.rent_anio_pct,
        fichero_id = excluded.fichero_id, pagina = excluded.pagina;

  return jsonb_build_object('fichero_id', v_fichero, 'paginas_nuevas', v_paginas);
end $$;

-- Pone un documento de referencia. Si el contenido no ha cambiado (la misma versión), no hace nada.
-- p: {espacio?: uuid | "publico", nombre, version, fuente?, datos? | texto?}. Público: lo lee cualquier espacio (INE, BCE, la ley).
create function public.faro_poner_documento(p jsonb) returns text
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
    insert into ref.documentos (espacio_id, nombre, version, fuente, datos, texto)
    values (v_espacio, p->>'nombre', p->>'version', p->>'fuente', p->'datos', p->>'texto');
  end if;
  return 'puesto';
end $$;

-- Pone un producto en el catálogo público. p: {isin, nombre, tipo, cotiza, clase}
create function public.faro_poner_producto(p jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into ref.productos (isin, nombre, tipo, cotiza, clase, clasificacion_supuesta)
  values (p->>'isin', p->>'nombre', p->>'tipo', (p->>'cotiza')::boolean, p->>'clase', false)
  on conflict (isin) where espacio_id is null
  do update set nombre = excluded.nombre, tipo = excluded.tipo, cotiza = excluded.cotiza, clase = excluded.clase, clasificacion_supuesta = false;
$$;

-- El espacio de la plantilla (para quien siembra o copia).
create function public.faro_plantilla() returns uuid
language sql stable security definer set search_path = '' as $$ select plataforma.plantilla() $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.faro_catalogo_productos(jsonb)', 'public.faro_poner_persona(jsonb)', 'public.faro_poner_cliente(jsonb)',
    'public.faro_importar_extracto(jsonb)', 'public.faro_importar_pdf(jsonb)', 'public.faro_poner_documento(jsonb)',
    'public.faro_poner_producto(jsonb)', 'public.faro_plantilla()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['plataforma.plantilla()', 'plataforma.espacio_de(jsonb)', 'plataforma.poner_fichero(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public', f);
  end loop;
end $$;
