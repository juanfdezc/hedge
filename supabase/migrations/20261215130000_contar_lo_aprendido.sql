-- Lo aprendido se cuenta, no se decide (decisión 100). Va detrás de `endurecer_plataforma`, sin tocarla.
--
-- `endurecer_plataforma` dejó que un cliente solo cambiara las frases aprendidas y las plantillas escritas aún sin decidir
-- («propuesta», «observada», «sin_formato»). Pero al usar una que la gestora ya aprobó, Hedge le suma una vez (`veces`,
-- `ultima`) como ese cliente: el UPDATE cambiaba cero filas, el cajón lo decía (`SinPermiso`) y el cliente recibía un error
-- en lugar de la respuesta fija. Lo mismo con una descartada.
--
-- Ahora: un cliente puede cambiar las de los clientes (`para = 'cliente'`), y un disparador decide qué. Si la que había, o la
-- que queda, está aprobada o descartada, solo cambian `veces` y `ultima`: ni la aprueba, ni la descarta, ni le cambia la
-- respuesta fija. Y lo que se lee (`escrito`) tiene que ser lo mismo que lo que deciden las políticas (`doc`).
--
-- No borra datos.

begin;

create or replace function plataforma.solo_contar_lo_decidido() returns trigger
language plpgsql set search_path = '' as $$
begin
  if plataforma.papel_actual() is distinct from 'cliente' then
    return new;
  end if;
  if new.escrito is not null and new.escrito::jsonb is distinct from new.doc then
    raise exception 'Lo que se lee y lo que se guarda no coinciden.' using errcode = '42501';
  end if;
  if (old.doc->>'estado' in ('aprobada', 'descartada') or new.doc->>'estado' in ('aprobada', 'descartada'))
     and (new.doc - 'veces' - 'ultima') is distinct from (old.doc - 'veces' - 'ultima') then
    raise exception 'Un cliente no decide lo aprendido: solo cuenta una vez más.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function plataforma.solo_contar_lo_decidido() from public;

drop trigger if exists solo_contar on agent.frases;
create trigger solo_contar before update on agent.frases
  for each row execute function plataforma.solo_contar_lo_decidido();
drop trigger if exists solo_contar on agent.escritas;
create trigger solo_contar before update on agent.escritas
  for each row execute function plataforma.solo_contar_lo_decidido();

-- El cliente, sobre las de los clientes; lo demás lo decide el disparador. La gestora y el sistema, como estaban.
drop policy if exists cambia on agent.frases;
create policy cambia on agent.frases for update to faro_app
  using (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema') or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente')))
  with check (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema') or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente')));

drop policy if exists cambia on agent.escritas;
create policy cambia on agent.escritas for update to faro_app
  using (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema') or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente')))
  with check (espacio_id = (select plataforma.espacio_actual())
    and (plataforma.papel_actual() in ('gestor', 'sistema') or (plataforma.papel_actual() = 'cliente' and doc->>'para' = 'cliente')));

select plataforma.politicas_de_una_vez();

commit;
