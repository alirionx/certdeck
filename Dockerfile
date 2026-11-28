# FR-IMG-1..4: multi-stage build; one image serves the API and the built SPA.

FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g "$(node -p 'require("./package.json").packageManager')"
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/backend apps/backend
COPY apps/frontend apps/frontend
RUN pnpm --filter @certdeck/shared build \
 && pnpm --filter @certdeck/backend build \
 && pnpm --filter @certdeck/frontend build \
 && pnpm --filter @certdeck/backend deploy --prod --legacy /out \
 && cp -r apps/frontend/dist /out/public

FROM node:24-bookworm-slim AS runtime
ARG APP_VERSION=0.0.0-dev
ARG REVISION=unknown
LABEL org.opencontainers.image.title="certdeck" \
      org.opencontainers.image.description="A web UI for cert-manager" \
      org.opencontainers.image.source="https://github.com/alirionx/certdeck" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${REVISION}" \
      org.opencontainers.image.licenses="Apache-2.0"
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    PORT=8080 \
    STATIC_DIR=/app/public
WORKDIR /app
COPY --from=build --chown=10001:10001 /out /app
# Numeric UID so Kubernetes can verify runAsNonRoot; nothing is written to the filesystem, so the
# image works with readOnlyRootFilesystem.
USER 10001:10001
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist/main.js"]
