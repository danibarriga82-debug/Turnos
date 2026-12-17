# API de Turnia para el servidor (Railway). Ver docs/despliegue.md.
FROM node:22-slim
RUN corepack enable
WORKDIR /app
# Primero solo las listas de paquetes: si no cambian, no se vuelven a descargar.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
COPY packages/db/package.json packages/db/
COPY packages/domain/package.json packages/domain/
# Solo la API y lo que usa (la app del móvil no hace falta en el servidor).
RUN pnpm install --frozen-lockfile --filter "@turnos/api..."
COPY . .
RUN pnpm --filter @turnos/api build
ENV NODE_ENV=production
# Al arrancar: prepara los roles y la base de datos (se puede repetir), aplica
# las migraciones que falten y arranca la API.
CMD ["sh", "-c", "pnpm db:bootstrap && pnpm db:migrate && pnpm --filter @turnos/api start"]
