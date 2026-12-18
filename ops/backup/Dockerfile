# Copia de seguridad de cada noche (servicio aparte en Railway, con cron).
# Ver docs/despliegue.md. pg_dump tiene que ser igual o más nuevo que el servidor.
FROM postgres:18-alpine
RUN apk add --no-cache curl
COPY ops/backup/common.sh ops/backup/backup.sh ops/backup/restore.sh /backup/
USER postgres
ENTRYPOINT []
CMD ["sh", "/backup/backup.sh"]
