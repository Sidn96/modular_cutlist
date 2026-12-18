# Build context: repository root. Requires packages/engine-wasm/node to be built (pnpm wasm) or the wasm stage below.
FROM rust:1-slim AS wasm
RUN cargo install wasm-pack --locked && rustup target add wasm32-unknown-unknown
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
RUN wasm-pack build crates/engine --release --target nodejs --out-dir /out/node --out-name engine

FROM node:22-slim AS build
# openssl here too, so Prisma detects the same OpenSSL as the runtime image and generates the matching engine.
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages packages
COPY apps/api apps/api
COPY --from=wasm /out/node packages/engine-wasm/node
# No `pnpm deploy`: pnpm 10 only deploys workspaces with inject-workspace-packages=true. The runtime image keeps the
# workspace instead, including dev dependencies, so the migrate service runs the pinned prisma CLI (a devDependency)
# rather than npx fetching the latest major.
RUN pnpm install --frozen-lockfile --filter @panelura/api... \
 && pnpm --filter @panelura/contracts build \
 && pnpm --filter @panelura/api exec prisma generate \
 && pnpm --filter @panelura/api build

FROM node:22-slim
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /src /src
WORKDIR /src/apps/api
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
