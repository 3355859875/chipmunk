# syntax=docker/dockerfile:1
# Chipmunk server + web app in one image. Data lives in the /data volume.
ARG BUN_VERSION=1.4.5

FROM oven/bun:${BUN_VERSION} AS build
WORKDIR /src
# Dependencies first, so source changes do not reinstall them.
COPY package.json bun.lock ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/sdk/package.json packages/sdk/
COPY packages/cli/package.json packages/cli/
RUN bun install --frozen-lockfile
COPY . .
RUN bun run --filter '@chipmunk/web' build \
 && rm -rf node_modules apps/*/node_modules packages/*/node_modules \
 && bun install --frozen-lockfile --production

FROM oven/bun:${BUN_VERSION}-slim
LABEL org.opencontainers.image.title="Chipmunk" \
      org.opencontainers.image.description="Self-hosted knowledge base for your company's AI agents" \
      org.opencontainers.image.source="https://github.com/3355859875/chipmunk" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
ENV NODE_ENV=production \
    CHIPMUNK_DATA_DIR=/data \
    CHIPMUNK_PORT=4517 \
    CHIPMUNK_HOST=0.0.0.0 \
    CHIPMUNK_LOG_FORMAT=json
COPY --from=build /src/package.json /src/bun.lock ./
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/packages/sdk ./packages/sdk
COPY --from=build /src/apps/server ./apps/server
COPY --from=build /src/apps/web/dist ./apps/web/dist
RUN mkdir -p /data && chown bun:bun /data
USER bun
VOLUME /data
EXPOSE 4517
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:4517/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["bun", "apps/server/src/index.ts"]
