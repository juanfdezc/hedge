-- La fase 4 de la plataforma (docs/plataforma.md, decisión 88): la web sin estado.
--
-- Cerrar un trabajo de la cola. Tomarlo ya estaba (faro_tomar_trabajo); faltaba decir cómo acabó: hecho, otra vez
-- más tarde (con espera creciente) o fallido del todo. Solo quien lo tomó lo cierra, y solo el servicio de trabajos.
--
-- Lo que se ha visto de la carpeta de la entidad: lo escribe el trabajador al leerla y lo enseña la web (Fuentes y la
-- consola), que ya no la lee. Lo ven la gestora y cumplimiento; lo escribe solo el sistema.
--
-- Y el espacio de la demo: hasta la fase 5 (un espacio por visitante), la web entra en la plantilla, y tiene que saber
-- cuál es sin poder leer la lista de espacios.
--
-- No borra datos.

begin;

create function public.faro_cerrar_trabajo(p_id uuid, p_quien text, p_error text default null, p_max_intentos integer default 5)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v plataforma.trabajos;
begin
  select * into v from plataforma.trabajos t where t.id = p_id for update;
  -- Solo quien lo tiene tomado: si su tiempo pasó y otro lo tomó, este llega tarde y no toca nada.
  if v.id is null or v.estado <> 'tomado' or v.tomado_por is distinct from p_quien then
    return 'no_era_tuyo';
  end if;
  if p_error is null then
    update plataforma.trabajos t set estado = 'hecho', acabado_en = now(), tomado_hasta = null, error = null where t.id = p_id;
    return 'hecho';
  end if;
  if v.intentos < greatest(p_max_intentos, 1) then
    -- Otra vez más tarde: 1, 2, 4, 8… minutos, como mucho una hora.
    update plataforma.trabajos t
       set estado = 'pendiente', tomado_por = null, tomado_hasta = null, error = left(p_error, 2000),
           disponible_en = now() + make_interval(mins => least(power(2, v.intentos - 1)::integer, 60))
     where t.id = p_id;
    return 'otra_vez';
  end if;
  update plataforma.trabajos t set estado = 'fallido', acabado_en = now(), tomado_hasta = null, error = left(p_error, 2000) where t.id = p_id;
  return 'fallido';
end $$;
revoke all on function public.faro_cerrar_trabajo(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.faro_cerrar_trabajo(uuid, text, text, integer) to service_role;

select plataforma.crear_cajon('agent', 'carpeta',
  p_lee     => $$plataforma.papel_actual() in ('gestor', 'cumplimiento', 'sistema')$$,
  p_escribe => $$plataforma.papel_actual() = 'sistema'$$,
  p_comentario => 'Lo que se sabe de la carpeta de la entidad: cada fichero visto y cómo entró. Lo escribe el trabajador.');

create function plataforma.espacio_de_la_demo() returns uuid
language sql stable security definer set search_path = '' as
$$ select plataforma.plantilla() $$;
revoke all on function plataforma.espacio_de_la_demo() from public, anon, authenticated;
grant execute on function plataforma.espacio_de_la_demo() to faro_app, service_role;

select plataforma.politicas_de_una_vez();

commit;
