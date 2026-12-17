FROM node:22.19.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN set -eu; \
  ok=0; \
  for attempt in 1 2 3 4 5; do \
    if npm ci; then ok=1; break; fi; \
    echo "npm ci falhou (tentativa ${attempt}/5); nova tentativa em 20s"; \
    sleep 20; \
  done; \
  test "$ok" = 1
RUN npm run build

FROM build AS api
ENV NODE_ENV=production
USER node
CMD ["node","apps/api/dist/server.js"]

FROM caddy:2.10.2-alpine AS web
COPY --from=build /app/apps/web/dist /srv
COPY infra/Caddyfile /etc/caddy/Caddyfile
