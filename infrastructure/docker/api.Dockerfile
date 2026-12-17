# Build context: repository root. Requires packages/engine-wasm/node to be built (pnpm wasm) or the wasm stage below.
FROM rust:1-slim AS wasm
RUN cargo install wasm-pack --locked && rustup target add wasm32-unknown-unknown
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
RUN wasm-pack build crates/engine --release --target nodejs --out-dir /out/node --out-name engine

FROM node:22-slim AS build
RUN corepack enable
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages packages
COPY apps/api apps/api
COPY --from=wasm /out/node packages/engine-wasm/node
RUN pnpm install --frozen-lockfile --filter @panelura/api... \
 && pnpm --filter @panelura/contracts build \
 && pnpm --filter @panelura/api exec prisma generate \
 && pnpm --filter @panelura/api build \
 && pnpm deploy --filter @panelura/api --prod /app \
 && cp -r apps/api/dist apps/api/prisma /app/ \
 && cd /app && npx prisma generate

FROM node:22-slim
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
