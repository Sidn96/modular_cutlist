# 0001 — One Rust geometry engine, compiled to WebAssembly, run in browser and server

Status: accepted (2026-12-16)

## Context
Cut lists must be identical whether the user sees them while designing or downloads them for the workshop. Two implementations (TS in the browser, something else on the server) would drift. Paid exports must be produced on the server, because anything built in the browser can be taken for free.

## Decision
- The engine is a Rust crate (`crates/engine`) with no I/O, no clock and no randomness.
- It is compiled with wasm-pack twice: `--target web` (loaded in a Web Worker for instant feedback) and `--target nodejs` (loaded by the API, which is authoritative for exports).
- Lengths are integers in tenths of a millimetre (`i64`), money in paise. Floating point appears only at the input boundary (`mm()` / `rupees()` with a documented rounding nudge).
- The JSON contract is versioned (`contractVersion: 1`); the engine rejects other versions.

## Consequences
- One test suite (Rust, incl. property tests) covers both runtimes.
- Rust toolchain + wasm-pack become build requirements.
- The TypeScript POC engine was deleted after its tests were ported.
