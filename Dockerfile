# Stage 1: build skye-backend/dist/main.js (self-contained ESM bundle via esbuild)
FROM node:22-slim AS builder
WORKDIR /app/skye-backend

COPY skye-backend/package.json skye-backend/package-lock.json ./
RUN npm ci --no-audit --no-fund --legacy-peer-deps

COPY skye-backend/build.mjs skye-backend/tsconfig.json ./
COPY skye-backend/stubs ./stubs
COPY skye-backend/src ./src
RUN NODE_OPTIONS="--max-old-space-size=1536" npm run build

# Stage 2: lean runtime with Node 22 + python3 (for pty_bridge.py) + git
FROM node:22-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000

WORKDIR /app/skye-frontend
COPY skye-frontend/package.json skye-frontend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

WORKDIR /app
COPY skye-frontend ./skye-frontend
COPY skye-backend/package.json skye-backend/tsconfig.json ./skye-backend/
COPY --from=builder /app/skye-backend/dist/main.js ./skye-backend/dist/main.js
COPY README.md ./README.md

RUN chown -R node:node /app
USER node

WORKDIR /app/skye-frontend
EXPOSE 3000

CMD ["node", "server.js"]
