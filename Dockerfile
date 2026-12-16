# Stage 1: build clew-code/dist/main.js (self-contained ESM bundle via esbuild)
FROM node:22-slim AS builder
WORKDIR /app/clew-code

COPY clew-code/package.json clew-code/package-lock.json ./
RUN npm ci --no-audit --no-fund --legacy-peer-deps

COPY clew-code/build.mjs clew-code/tsconfig.json ./
COPY clew-code/stubs ./stubs
COPY clew-code/src ./src
RUN NODE_OPTIONS="--max-old-space-size=1536" npm run build

# Stage 2: lean runtime with Node 22 + python3 (for pty_bridge.py) + git
FROM node:22-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000

WORKDIR /app/cli-web
COPY cli-web/package.json cli-web/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

WORKDIR /app
COPY cli-web ./cli-web
COPY clew-code/package.json clew-code/tsconfig.json ./clew-code/
COPY --from=builder /app/clew-code/dist/main.js ./clew-code/dist/main.js
COPY README.md ./README.md

RUN chown -R node:node /app
USER node

WORKDIR /app/cli-web
EXPOSE 3000

CMD ["node", "server.js"]
