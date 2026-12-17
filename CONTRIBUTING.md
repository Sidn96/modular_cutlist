# Contributing

## Rules that protect manufacturing accuracy
1. Geometry lives only in `crates/engine`. The web app and API never compute panel sizes themselves.
2. Every geometry change needs a hand-calculated test in `crates/engine/tests/` and an update to `docs/geometry/CABINET_RULES.md`.
3. Lengths are integer tenths of a millimetre; money is integer paise. No floats past the input boundary.
4. Changing the JSON shape means bumping `CONTRACT_VERSION` and handling stored revisions.
5. Never describe nesting as "optimal" or a machine as "compatible" without a recorded test on that machine.

## Rules that protect customers
- Every tenant query goes through `withOrg`. `withSystem` needs a reason and an entry in `docs/security/SECURITY.md`.
- Plan limits are enforced in the API; the UI only reflects them.
- Secrets come from the environment only.

## Before opening a PR
`cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && pnpm typecheck && pnpm test && pnpm --filter @panelura/web build`. Add a decision record in `docs/decisions/` for any architectural choice.
