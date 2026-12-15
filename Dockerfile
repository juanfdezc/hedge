# Hedge en una imagen (docs/plataforma.md §13): tres arranques, `web`, `trabajo` e `ingesta`.
#   docker build -t hedge .
#   docker run -p 8080:8080 -e FARO_DATOS=postgres … hedge web
FROM node:24.14.0-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.23.0 && npm cache clean --force
WORKDIR /app

# Las dependencias, aparte: si solo cambia el código, esta capa se reaprovecha.
FROM base AS dependencias
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

FROM dependencias AS compilar
COPY . .
RUN pnpm --filter @faro/web build && rm -rf apps/web/.next/cache

FROM base AS final
ENV NODE_ENV=production FARO_RAIZ=/app PORT=8080
COPY --from=compilar /app /app
RUN chmod +x /app/scripts/arrancar.sh
# Sin privilegios y con /app solo lectura: lo que escribe va a la base o a Storage.
USER node
EXPOSE 8080
ENTRYPOINT ["/app/scripts/arrancar.sh"]
CMD ["web"]
