-- La plataforma, fase 6: un acceso al MCP por persona (decisión 90).
-- Cada persona (un cliente o una gestora) crea sus accesos desde la web, dentro de su espacio, y los retira cuando quiere.
-- Solo se guarda la huella (sha256) del token: el token se enseña una vez y no se puede volver a ver. Un acceso caduca
-- como mucho con su espacio. La web entra con `faro_app`, que no ve la tabla: lo hace todo con estas funciones, que solo
-- tocan los accesos de quien ha entrado (plataforma.entrar). No borra datos.

begin;

-- Como mucho tantos accesos vivos por persona: lo bastante para varios asistentes, no para repartirlos.
create function plataforma.max_accesos_por_persona() returns integer
language sql immutable set search_path = '' as $$ select 5 $$;

-- Crea un acceso para quien ha entrado. p_huella: el sha256 del token (lo genera la web, no la base). p_dias: cuántos
-- días vale, de 1 a 90, y nunca más que su espacio. Devuelve su id y cuándo caduca.
create function plataforma.crear_mi_acceso(p_huella text, p_nota text default null, p_dias integer default 30,
  out id uuid, out caduca_en timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_actual();
  v_persona text := plataforma.persona_actual();
  v_papel   text := plataforma.papel_actual();
  v_fin     timestamptz;
begin
  if v_espacio is null or v_persona is null or v_papel not in ('cliente', 'gestor') then
    raise exception 'Solo un cliente o una gestora que ha entrado en su espacio crea un acceso.' using errcode = '42501';
  end if;
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then
    raise exception 'La huella del token no es un sha256.' using errcode = '22023';
  end if;
  -- Un cerrojo por persona: dos peticiones a la vez no pasan las dos del máximo.
  perform pg_advisory_xact_lock(hashtextextended('acceso:' || v_espacio::text || ':' || v_persona, 0));
  if (select count(*) from plataforma.accesos a
       where a.espacio_id = v_espacio and a.persona = v_persona and a.revocado_en is null
         and (a.caduca_en is null or a.caduca_en > now())) >= plataforma.max_accesos_por_persona() then
    raise exception 'Ya tienes % accesos vivos: retira uno antes de crear otro.', plataforma.max_accesos_por_persona()
      using errcode = '54000';
  end if;
  v_fin := now() + make_interval(days => least(greatest(coalesce(p_dias, 30), 1), 90));
  select least(v_fin, coalesce(e.caduca_en, v_fin)) into v_fin from plataforma.espacios e where e.id = v_espacio;
  insert into plataforma.accesos (espacio_id, persona, token_sha256, nota, caduca_en)
  values (v_espacio, v_persona, p_huella, left(nullif(trim(p_nota), ''), 80), v_fin)
  returning accesos.id, accesos.caduca_en into id, caduca_en;
end $$;

-- Los accesos de quien ha entrado (nunca la huella).
create function plataforma.mis_accesos()
returns table (id uuid, nota text, creado_en timestamptz, caduca_en timestamptz, usado_en timestamptz, vivo boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.nota, a.creado_en, a.caduca_en, a.usado_en,
         a.revocado_en is null and (a.caduca_en is null or a.caduca_en > now())
    from plataforma.accesos a
   where a.espacio_id = plataforma.espacio_actual() and a.persona = plataforma.persona_actual()
     and plataforma.papel_actual() in ('cliente', 'gestor')
     and a.revocado_en is null
   order by a.creado_en desc
$$;

-- Retira un acceso suyo. Devuelve si lo era (uno de otra persona, o que no existe, da false: lo mismo para quien pregunta).
create function plataforma.retirar_mi_acceso(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update plataforma.accesos a set revocado_en = now()
   where a.id = p_id and a.espacio_id = plataforma.espacio_actual() and a.persona = plataforma.persona_actual()
     and plataforma.papel_actual() in ('cliente', 'gestor') and a.revocado_en is null;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;

revoke all on function plataforma.crear_mi_acceso(text, text, integer) from public;
revoke all on function plataforma.mis_accesos() from public;
revoke all on function plataforma.retirar_mi_acceso(uuid) from public;
grant execute on function plataforma.crear_mi_acceso(text, text, integer) to faro_app;
grant execute on function plataforma.mis_accesos() to faro_app;
grant execute on function plataforma.retirar_mi_acceso(uuid) to faro_app;

-- Un acceso para el espacio de la demo (o el que se diga), desde la línea de órdenes (`pnpm accesos`). Solo el servicio.
-- p: {espacio?, persona, huella, nota?, dias?}. La persona tiene que existir en ese espacio.
create function public.faro_crear_acceso(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_de(p);
  v_persona text := p->>'persona';
  v_id uuid;
  v_fin timestamptz;
begin
  if not exists (select 1 from sec.personas x where x.espacio_id = v_espacio and x.clave = v_persona and x.doc->>'rol' in ('cliente', 'gestor')) then
    raise exception 'No hay un cliente ni una gestora «%» en ese espacio.', v_persona;
  end if;
  if coalesce(p->>'huella', '') !~ '^[0-9a-f]{64}$' then
    raise exception 'La huella del token no es un sha256.';
  end if;
  v_fin := now() + make_interval(days => least(greatest(coalesce((p->>'dias')::integer, 30), 1), 365));
  select least(v_fin, coalesce(e.caduca_en, v_fin)) into v_fin from plataforma.espacios e where e.id = v_espacio;
  insert into plataforma.accesos (espacio_id, persona, token_sha256, nota, caduca_en)
  values (v_espacio, v_persona, p->>'huella', left(nullif(trim(p->>'nota'), ''), 80), v_fin)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'espacio', v_espacio, 'caduca_en', v_fin);
end $$;
revoke all on function public.faro_crear_acceso(jsonb) from public, anon, authenticated;
grant execute on function public.faro_crear_acceso(jsonb) to service_role;

-- Retirar los de una persona, o todos los de un espacio, desde la línea de órdenes. Solo el servicio.
create function public.faro_retirar_accesos(p jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update plataforma.accesos a set revocado_en = now()
   where a.espacio_id = plataforma.espacio_de(p) and a.revocado_en is null
     and (p->>'persona' is null or a.persona = p->>'persona')
     and (p->>'id' is null or a.id = (p->>'id')::uuid);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.faro_retirar_accesos(jsonb) from public, anon, authenticated;
grant execute on function public.faro_retirar_accesos(jsonb) to service_role;

select plataforma.politicas_de_una_vez();

commit;
