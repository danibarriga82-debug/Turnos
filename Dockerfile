# API de Turnia y su versión web para el servidor (Railway). Ver docs/despliegue.md.
FROM node:22-slim AS base
RUN corepack enable
WORKDIR /app
# Primero solo las listas de paquetes: si no cambian, no se vuelven a descargar.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
COPY packages/db/package.json packages/db/
COPY packages/domain/package.json packages/domain/

# La app exportada para el navegador.
FROM base AS web
RUN pnpm install --frozen-lockfile --filter "@turnos/mobile..."
COPY apps/mobile apps/mobile
RUN cd apps/mobile && CI=1 EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 pnpm exec expo export -p web --output-dir /web

FROM base
# Solo la API y lo que usa.
RUN pnpm install --frozen-lockfile --filter "@turnos/api..."
COPY . .
RUN pnpm --filter @turnos/api build
COPY --from=web /web /app/web
# CLIENT_IP_HEADER: la cabecera en la que Railway pone la IP de quien llama.
ENV NODE_ENV=production WEB_DIR=/app/web CLIENT_IP_HEADER=x-real-ip
# Al arrancar: prepara los roles y la base de datos (se puede repetir), aplica
# las migraciones que falten y arranca la API.
CMD ["sh", "-c", "pnpm db:bootstrap && pnpm db:migrate && pnpm --filter @turnos/api start"]
