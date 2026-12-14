-- Solo para la base local (pnpm base). En un proyecto de Supabase esto ya existe: lo pone su servicio de Storage.
-- La imagen de Postgres de Supabase trae los roles (anon, authenticated, service_role…) y el esquema storage vacío.
create schema if not exists storage;
create table if not exists storage.buckets (
  id     text primary key,
  name   text not null,
  public boolean not null default false
);
grant usage on schema storage to postgres;
grant all on storage.buckets to postgres;
