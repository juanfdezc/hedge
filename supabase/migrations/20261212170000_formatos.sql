-- Formatos de extracto aprendidos: cómo leer el fichero de un banco que el diccionario no entiende.
-- Los propone un modelo (o el gestor), el código los comprueba contra el fichero entero y se guardan por la huella
-- de la cabecera. La próxima vez ese banco se lee sin modelo. Ver src/ingesta/mapeo-asistido.ts.
create table ref.formatos (
  huella       text primary key,
  hoja         text not null,
  fila_cabecera integer not null,
  columnas     jsonb not null,
  tipos        jsonb not null default '{}'::jsonb,
  fechas       text check (fechas in ('dmy', 'mdy')),
  origen       text not null check (origen in ('modelo', 'gestor')),
  modelo       text,
  explicacion  text,
  confirmado   boolean not null default false,
  creado       timestamptz not null default now()
);
alter table ref.formatos enable row level security;
comment on table ref.formatos is 'Mapeos de columnas y conceptos por banco, validados contra un fichero real. confirmado = revisado por el gestor.';
