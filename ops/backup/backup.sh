#!/bin/sh
# Copia la base de datos entera al almacén y comprueba que ha llegado bien.
. /backup/common.sh
wait_for_db
slot=$(printf '%02d' $(( $(date -u +%s) / 86400 % KEEP_DAYS )))
object="turnia-$slot.dump"

pg_dump --format=custom --file="$WORK/copy.dump"
# Una copia dañada o sin las tablas principales no debe pisar a una buena.
pg_restore --list "$WORK/copy.dump" > "$WORK/list"
for table in users organizations groups roster_assignments; do
  grep -q " TABLE DATA [a-z]* $table " "$WORK/list" || { echo "La copia no tiene la tabla $table" >&2; exit 1; }
done

s3 "$object" --upload-file "$WORK/copy.dump" --output /dev/null
s3 "$object" --output "$WORK/check.dump"
cmp "$WORK/copy.dump" "$WORK/check.dump"
echo "Copia guardada y comprobada: $object, $(wc -c < "$WORK/copy.dump") bytes, $(date -u +%FT%TZ)"
