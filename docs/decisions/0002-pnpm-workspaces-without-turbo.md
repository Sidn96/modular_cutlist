# 0002 — pnpm workspaces, no Turborepo/Nx

Status: accepted (2026-12-16)

Five packages with a short, linear build (wasm → contracts → apps) do not need a task-graph cache. `pnpm -r` runs scripts in dependency order. Revisit if CI time exceeds ~10 minutes.
