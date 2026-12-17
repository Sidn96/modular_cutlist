# Build context: repository root.
FROM rust:1-slim AS wasm
RUN cargo install wasm-pack --locked && rustup target add wasm32-unknown-unknown
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
RUN wasm-pack build crates/engine --release --target web --out-dir /out/web --out-name engine

FROM node:22-slim AS build
RUN corepack enable
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages packages
COPY apps/web apps/web
COPY --from=wasm /out/web packages/engine-wasm/web
RUN pnpm install --frozen-lockfile --filter @panelura/web... && pnpm --filter @panelura/contracts build && pnpm --filter @panelura/web build

FROM caddy:2-alpine
COPY infrastructure/docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/apps/web/dist /srv
