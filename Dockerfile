# syntax=docker/dockerfile:1.7
FROM oven/bun:1.4 AS builder
WORKDIR /app
COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile
COPY . .
RUN bun run build

# The server uses nothing but Bun itself, so there are no packages in the image.
FROM oven/bun:1.4-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3340 DATA_DIR=/data
COPY shared ./shared
COPY server ./server
COPY --from=builder /app/dist ./dist
USER bun
EXPOSE 3340
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:3340/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "server/index.ts"]
