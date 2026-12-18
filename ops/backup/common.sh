# Funciones comunes de copia y recuperación. Necesita:
#   PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE          (superusuario de PostgreSQL)
#   BUCKET ENDPOINT REGION ACCESS_KEY_ID SECRET_ACCESS_KEY  (almacén S3)
set -eu
umask 077
for name in PGHOST PGUSER PGPASSWORD PGDATABASE BUCKET ENDPOINT REGION ACCESS_KEY_ID SECRET_ACCESS_KEY; do
  eval "value=\${$name:-}"
  [ -n "$value" ] || { echo "Falta la variable de entorno $name" >&2; exit 1; }
done

# Cuántas copias se guardan: cada día pisa la de hace KEEP_DAYS días.
KEEP_DAYS=30
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# s3 <objeto> [opciones de curl]. Las claves van por la entrada estándar para
# que no salgan en la lista de procesos. Dirección: https://<almacén>.<servidor>/<objeto>
s3() {
  object=$1; shift
  printf 'user = "%s:%s"\n' "$ACCESS_KEY_ID" "$SECRET_ACCESS_KEY" |
    curl -K - --silent --show-error --fail --retry 4 --retry-delay 3 --retry-all-errors \
      --connect-timeout 15 --max-time 600 --aws-sigv4 "aws:amz:$REGION:s3" "$@" \
      "${ENDPOINT%%://*}://$BUCKET.${ENDPOINT#*://}/$object"
}

# La red interna de Railway puede tardar unos segundos en estar lista.
wait_for_db() {
  tries=0
  until pg_isready -q -t 5; do
    tries=$((tries + 1))
    [ "$tries" -lt 20 ] || { echo 'La base de datos no responde' >&2; exit 1; }
    sleep 3
  done
}
