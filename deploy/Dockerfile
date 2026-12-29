# Mondoir Collection Manager Self-Hosted Production Image (Multi-Stage Node 24)
FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json VERSION ./
COPY lib ./lib
COPY artifacts/api-server ./artifacts/api-server
COPY artifacts/art-collection ./artifacts/art-collection
RUN pnpm install --frozen-lockfile
COPY scripts/collect-licences.mjs ./scripts/
COPY licences ./licences
RUN node scripts/collect-licences.mjs /app /app/third-party
RUN APP_VERSION="$(tr -d '[:space:]' < VERSION)" NODE_ENV=production pnpm --filter @workspace/api-server run build
RUN APP_VERSION="$(tr -d '[:space:]' < VERSION)" PORT=8080 BASE_PATH=/ pnpm --filter @workspace/art-collection run build

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV MONDOIR_CM_DATA_DIR=/app/data
ENV MONDOIR_CM_PUBLIC_DIR=/app/public
RUN apk upgrade --no-cache && \
    apk add --no-cache postgresql-client wget && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack && \
    addgroup -g 1001 -S mondoir && adduser -u 1001 -S mondoir -G mondoir
COPY --from=builder /app/VERSION ./VERSION
COPY --from=builder /app/artifacts/api-server/dist ./api
COPY --from=builder /app/artifacts/art-collection/dist/public ./public
COPY --from=builder /app/lib/db/drizzle ./drizzle
# Redistribution terms travel with the image.
COPY LICENSE NOTICE THIRD_PARTY_NOTICES.md DEPENDENCIES-1.md DEPENDENCIES-2.md ./
COPY --from=builder /app/third-party ./third-party
RUN mkdir -p /app/data/backups /app/data/updater /app/data/media /app/data/documents && \
    chown -R mondoir:mondoir /app/data && \
    chmod 700 /app/data /app/data/backups /app/data/updater /app/data/media /app/data/documents
USER mondoir
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/healthz || exit 1
CMD ["node", "/app/api/index.mjs"]
