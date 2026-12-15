#!/bin/bash
# La copia de la base de Hedge, cada noche (decisión 96). En Cloud Run, como el trabajo hedge-copia:
#   1. pg_dump de los esquemas de Hedge (sec, silver, bronze, ref, gold, agent y plataforma) a la carpeta de las copias
#      (un cubo privado de Cloud Storage en Fráncfort, montado en /copias, que borra lo de más de 30 días);
#   2. la restaura en un Postgres vacío dentro del mismo contenedor, con los roles que nombran sus políticas;
#   3. compara, tabla por tabla, las filas de la copia con las restauradas, y mira que la plantilla de la demo está.
# Si algo no cuadra, sale con 1 y el trabajo queda fallido. Lo de las funciones public.faro_* y Storage (los originales)
# no va en la copia: las funciones salen de las migraciones y los originales, de la siembra o caducan con su espacio.
set -euo pipefail
: "${FARO_BASE_URL:?Falta FARO_BASE_URL (el secreto faro-base-url)}"
CARPETA=${FARO_COPIAS:-/copias}
DIA=$(date -u +%Y-%m-%dT%H%MZ)
COPIA="$CARPETA/hedge-$DIA.dump"
ESQUEMAS=(agent bronze gold plataforma ref sec silver)
TMP=$(mktemp -d)
trap 'su postgres -c "pg_ctl -D $TMP/datos -m fast stop" >/dev/null 2>&1 || true' EXIT

echo "1/3 · Copia de la base → $COPIA"
args=(); for e in "${ESQUEMAS[@]}"; do args+=(--schema="$e"); done
URL_SIN_CLAVE="$FARO_BASE_URL"
if [[ "$FARO_BASE_URL" =~ ^([^:]+://[^:@/]+):([^@]+)@(.+)$ ]]; then
  _p="${BASH_REMATCH[2]//\\/\\\\}"
  printf -v PGPASSWORD '%b' "${_p//%/\\x}"
  export PGPASSWORD
  URL_SIN_CLAVE="${BASH_REMATCH[1]}@${BASH_REMATCH[3]}"
fi
pg_dump "$URL_SIN_CLAVE" --format=custom --no-owner "${args[@]}" --file="$TMP/copia.dump"
unset PGPASSWORD
echo "    $(du -h "$TMP/copia.dump" | cut -f1)"

echo "2/3 · Restaurarla en un Postgres vacío"
chown postgres "$TMP"
su postgres -c "initdb -D $TMP/datos -A trust -E UTF8 >/dev/null && pg_ctl -D $TMP/datos -o \"-k $TMP -c listen_addresses=''\" -l $TMP/log -w start >/dev/null"
P=(psql -h "$TMP" -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt)
"${P[@]}" -c "create role faro_app; create role service_role; create role anon; create role authenticated; create role authenticator;"
pg_restore -h "$TMP" -U postgres -d postgres --no-owner --exit-on-error "$TMP/copia.dump"

echo "3/3 · Filas de la copia frente a las restauradas"
# En la copia: una línea por fila en cada bloque COPY (los saltos de línea dentro de un valor van escapados).
pg_restore --data-only -f - "$TMP/copia.dump" | awk '
  /^COPY / { t = $2; n = 0; dentro = 1; next }
  dentro && /^\\\.$/ { print t, n; dentro = 0; next }
  dentro { n++ }' | sort > "$TMP/en-la-copia"
"${P[@]}" -c "select format('select %L || '' '' || count(*) from %s;', format('%I.%I', n.nspname, c.relname), format('%I.%I', n.nspname, c.relname))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname = any('{$(IFS=,; echo "${ESQUEMAS[*]}")}')" | "${P[@]}" | sort > "$TMP/restauradas"
# Las tablas vacías no tienen bloque COPY: cuentan como 0.
join -a2 -e 0 -o '0,1.2,2.2' "$TMP/en-la-copia" "$TMP/restauradas" > "$TMP/cuadre"
mal=$(awk '$2 != $3' "$TMP/cuadre")
tablas=$(wc -l < "$TMP/cuadre"); filas=$(awk '{ s += $3 } END { print s + 0 }' "$TMP/cuadre")
plantilla=$("${P[@]}" -c "select count(*) from plataforma.espacios where id = plataforma.espacio_de_la_demo()" 2>/dev/null || echo 0)
clientes=$("${P[@]}" -c "select count(*) from sec.clientes")
{
  echo "{\"copia\": \"$(basename "$COPIA")\", \"tablas\": $tablas, \"filas\": $filas, \"clientes\": $clientes, \"plantilla\": $plantilla,"
  echo " \"no_cuadran\": $(printf '%s' "$mal" | awk 'BEGIN{printf "["} NF{printf "%s\"%s: %s en la copia, %s restauradas\"", (n++?", ":""), $1, $2, $3} END{printf "]"}')}"
} > "$TMP/copia.json"
cat "$TMP/copia.json"
if [ -n "$mal" ]; then echo "La copia no se restaura igual:"; echo "$mal"; exit 1; fi
if [ "$plantilla" != "1" ] || [ "$clientes" = "0" ]; then echo "La copia restaurada no tiene la plantilla de la demo o no tiene clientes."; exit 1; fi
cp "$TMP/copia.dump" "$COPIA.parcial" && mv "$COPIA.parcial" "$COPIA"
cp "$TMP/copia.json" "$COPIA.json.parcial" && mv "$COPIA.json.parcial" "$COPIA.json"
echo "Bien: $tablas tablas y $filas filas, restauradas igual."
