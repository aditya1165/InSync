# Increment 1 fixture-mode image (design §3).
FROM node:24-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++
WORKDIR /app
COPY package.json package-lock.json ./
ENV npm_config_nodedir=/usr/local
RUN npm ci
COPY client ./client
COPY shared ./shared
COPY vite.config.ts ./
RUN npx vite build && npm prune --omit=dev

FROM node:24-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
VOLUME ["/data"]
EXPOSE 8080

FROM runtime AS e6-probe
COPY shared ./shared
COPY server/http/session.ts ./server/http/session.ts
COPY server/store/volume.ts ./server/store/volume.ts
COPY scripts/e6-host-probe.ts ./scripts/e6-host-probe.ts
CMD ["node", "scripts/e6-host-probe.ts"]

FROM runtime AS fixture
ENV MODE=fixture
COPY --from=build /app/dist ./dist
COPY shared ./shared
COPY server ./server
COPY config ./config
COPY fixtures ./fixtures
CMD ["node", "server/main.ts"]
