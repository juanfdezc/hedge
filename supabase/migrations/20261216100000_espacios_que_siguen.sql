-- Un espacio de visitante sigue vivo mientras se usa (decisión 102). Antes caducaba a las 48 horas de abrirse, se usara o
-- no, y con él el acceso de su asistente: quien conectaba Claude un día no podía seguir probándolo la semana siguiente.
-- Ahora cada uso (una página de la web, una pregunta al MCP) lo alarga hasta `dias_sin_uso()` días desde ese momento; se
-- borra cuando pasan esos días sin que nadie lo use, o cuando su visitante lo borra. Un acceso al MCP ya no lleva la fecha
-- de su espacio: dura lo que se pidió y deja de valer si el espacio desaparece (`resolver_acceso` ya lo comprobaba).
-- No borra datos.

begin;

-- Cuántos días sigue vivo un espacio de visitante sin que nadie lo use.
create function plataforma.dias_sin_uso() returns integer
language sql immutable set search_path = '' as $$ select 14 $$;

-- La web lo llama al enseñar una página: alarga el espacio en el que ha entrado hasta p_horas desde ahora (de 1 a 720).
-- Solo escribe si gana más de una hora, así que una página tras otra no es una escritura tras otra. Devuelve hasta cuándo.
create function plataforma.seguir_espacio(p_horas integer default null) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_espacio uuid := plataforma.espacio_actual();
  v_horas   integer := least(greatest(coalesce(p_horas, plataforma.dias_sin_uso() * 24), 1), 720);
  v_hasta   timestamptz;
begin
  if v_espacio is null then return null; end if;
  update plataforma.espacios e set caduca_en = now() + make_interval(hours => v_horas)
   where e.id = v_espacio and e.clase = 'demo' and e.caduca_en > now()
     and e.caduca_en < now() + make_interval(hours => v_horas) - interval '1 hour'
  returning e.caduca_en into v_hasta;
  if v_hasta is null then
    select coalesce(e.caduca_en, 'infinity'::timestamptz) into v_hasta from plataforma.espacios e
     where e.id = v_espacio and (e.caduca_en is null or e.caduca_en > now());
  end if;
  return v_hasta;
end $$;
revoke all on function plataforma.seguir_espacio(integer) from public;
grant execute on function plataforma.seguir_espacio(integer) to faro_app;

-- De un token a quién es, como antes; y usarlo alarga su espacio (un asistente que pregunta cuenta como un uso).
create or replace function plataforma.resolver_acceso(p_token_sha256 text, out espacio_id uuid, out persona text)
language plpgsql security definer set search_path = '' as $$
declare v_dias integer := plataforma.dias_sin_uso();
begin
  update plataforma.accesos a set usado_en = now()
   where a.token_sha256 = p_token_sha256 and a.revocado_en is null and (a.caduca_en is null or a.caduca_en > now())
     and exists (select 1 from plataforma.espacios e where e.id = a.espacio_id and (e.caduca_en is null or e.caduca_en > now()))
  returning a.espacio_id, a.persona into espacio_id, persona;
  if espacio_id is not null then
    update plataforma.espacios e set caduca_en = now() + make_interval(days => v_dias)
     where e.id = resolver_acceso.espacio_id and e.clase = 'demo'
       and e.caduca_en < now() + make_interval(days => v_dias) - interval '1 hour';
  end if;
end $$;

-- Un acceso dura los días que se pidieron (de 1 a 90), sin cortarse en la fecha de su espacio de hoy: el espacio se
-- alarga al usarse, y si desaparece, el acceso deja de valer.
create or replace function plataforma.crear_mi_acceso(p_huella text, p_nota text default null, p_dias integer default 30,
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
  perform pg_advisory_xact_lock(hashtextextended('acceso:' || v_espacio::text || ':' || v_persona, 0));
  if (select count(*) from plataforma.accesos a
       where a.espacio_id = v_espacio and a.persona = v_persona and a.revocado_en is null
         and (a.caduca_en is null or a.caduca_en > now())) >= plataforma.max_accesos_por_persona() then
    raise exception 'Ya tienes % accesos vivos: retira uno antes de crear otro.', plataforma.max_accesos_por_persona()
      using errcode = '54000';
  end if;
  v_fin := now() + make_interval(days => least(greatest(coalesce(p_dias, 30), 1), 90));
  insert into plataforma.accesos (espacio_id, persona, token_sha256, nota, caduca_en)
  values (v_espacio, v_persona, p_huella, left(nullif(trim(p_nota), ''), 80), v_fin)
  returning accesos.id, accesos.caduca_en into id, caduca_en;
end $$;

create or replace function public.faro_crear_acceso(p jsonb) returns jsonb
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
  insert into plataforma.accesos (espacio_id, persona, token_sha256, nota, caduca_en)
  values (v_espacio, v_persona, p->>'huella', left(nullif(trim(p->>'nota'), ''), 80), v_fin)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'espacio', v_espacio, 'caduca_en', v_fin);
end $$;

-- Los accesos vivos que se cortaron en la fecha de su espacio pasan a durar treinta días desde que se crearon, como el
-- permiso de un asistente; y sus espacios, a seguir vivos mientras se usen.
update plataforma.accesos a set caduca_en = greatest(a.caduca_en, a.creado_en + interval '30 days')
 where a.revocado_en is null and a.caduca_en > now()
   and exists (select 1 from plataforma.espacios e where e.id = a.espacio_id and e.clase = 'demo' and e.caduca_en = a.caduca_en);

select plataforma.politicas_de_una_vez();

commit;
