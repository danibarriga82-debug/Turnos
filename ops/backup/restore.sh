#!/bin/sh
# Recupera una copia en una base de datos NUEVA; nunca toca la que está en uso.
#   sh /backup/restore.sh list
#   sh /backup/restore.sh turnia-07.dump turnos_recuperada
. /backup/common.sh
if [ "${1:-}" = list ]; then
  slot=0; found=0
  while [ "$slot" -lt "$KEEP_DAYS" ]; do
    object=$(printf 'turnia-%02d.dump' "$slot")
    if s3 "$object" --head --retry 0 > "$WORK/head" 2>/dev/null; then
      echo "$object  $(tr -d '\r' < "$WORK/head" | sed -n 's/^last-modified: //Ip')"
      found=1
    fi
    slot=$((slot + 1))
  done
  [ "$found" = 1 ] || { echo 'No hay copias (o no se puede leer el almacén)' >&2; exit 1; }
  exit 0
fi
[ $# -eq 2 ] || { echo 'Uso: restore.sh list | restore.sh <copia> <base de datos nueva>' >&2; exit 1; }
wait_for_db
s3 "$1" --output "$WORK/copy.dump"
pg_restore --list "$WORK/copy.dump" > /dev/null
# Falla si la base de datos ya existe o si faltan los roles (los crea la API al arrancar).
createdb --maintenance-db=postgres --owner=turnos_owner "$2"
pg_restore --exit-on-error --single-transaction --dbname="$2" "$WORK/copy.dump"
echo "Copia $1 recuperada en la base de datos $2"
