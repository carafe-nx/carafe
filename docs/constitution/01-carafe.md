# 01 — Carafe Domain Codex (CAR-01..CAR-10)

Scope: Carafe desktop app (`app/`), Rust/Tauri core and adapters, React/TypeScript UI, runtime packing, and repository hygiene.

## CAR-01 [HARD FAIL] — Layered App Architecture & Pure Core

Dependencies in `app/` point strictly inward: `ui` → `carafe-desktop` commands → adapters → `carafe-core`.
`carafe-core` depends only on `serde`, `thiserror`, and `ts-rs`; no Tauri, filesystem, processes, time, or randomness.
`ui/src` layers point strictly top down: `app/` → `pages/<screen>/` → `features/<feature>/` → `shared/{api,ui,i18n,theme}`.
Features MUST NOT import other features.

## CAR-02 [HARD FAIL] — Rust Strictness, Error Propagation & Unsafe Ban

Rust crates use Edition 2024 and default rustfmt; `cargo fmt --check` and `cargo clippy --workspace --all-targets -- -D warnings` MUST pass.
Domain values use validated newtypes and `enum`s; errors use `thiserror` and `?`; `unwrap` and `expect` live only in tests.
`unsafe` is forbidden everywhere except `carafe-mtp/src/wpd.rs`.

## CAR-03 [HARD FAIL] — Tauri Commands & Generated Bindings Sync

Tauri commands are `async`; long work runs in `tauri::async_runtime::spawn_blocking`, and progress emits events named `<area>://<what>`.
Window-facing types derive `Serialize`/`Deserialize` with `camelCase` and `ts_rs::TS` with `#[ts(export)]`.
Files in `app/ui/src/shared/api/bindings/` change only by running `cargo test` and MUST stay committed in sync with Rust types.
Window permissions in `carafe-desktop/capabilities/` remain minimal.

## CAR-04 [HARD FAIL] — React, TypeScript & Styling Contract

TypeScript compiles in `strict` mode with real types instead of `any`.
Components are functions with one PascalCase exported component per file; hooks use `useWhat.ts`.
Styles use CSS Modules (`*.module.css`) referencing only variables from `shared/theme/tokens.css`.
Every UI string uses an i18next key present in all 15 files under `app/ui/src/shared/i18n/locales/`.

## CAR-05 [HARD FAIL] — Key Material & Runtime Secret Isolation

`prod.keys` is read from the configured path only to validate keys and pack NSPs.
Key contents stay strictly in process memory and MUST NEVER enter logs, events, `carafe.json`, or git.
Firmware, games, NSPs, and console keys MUST NEVER be committed to the repository.

## CAR-06 [HARD FAIL] — Release Archive & Staging Atomicity

Runtime packing replaces `carafe-runtime.bin` only after the new archive is complete, holding the archive lock and reclaiming unfinished staging files on retry.
Runtime layout assembly occurs in a sibling staging directory so the previous layout survives failures and interrupted replacements recover on the next build.
Release and downloaded runtime archives MUST be verified against their pinned SHA-256 checksums.

## CAR-07 [HARD FAIL] — Clean Container Builds & Pinned Submodules

The runtime and hacBrewPack build only in Docker containers (`docker compose run --rm dxwrapper`, `runtime`, `hacbrewpack`).
Git for Windows MUST NOT fetch submodules (line endings are rewritten inside containers).
Third-party sources in `external/` are pinned commits and MUST NOT be edited directly; changes live in `runtime/patches/` and `tools/hacbrewpack/patches/`.

## CAR-08 [HARD FAIL] — Zero Ordinary Comments & Clean Code Bounds

In line with `CORE-02` and `CORE-03`, ordinary comments are forbidden in code, scripts, YAML, TOML, and markup.
Public Rust items document contracts (`# Errors`, `# Panics`) with `///` or `//!` without history or rationale.
Governance scripts and new helpers stay `<= 60` lines per function, `<= 400` lines per file, nesting `<= 3`, and `<= 5` parameters.

## CAR-09 [HARD FAIL] — Personal Directory & Environment Isolation

Scripts, hooks, tests, and agents MUST NEVER read, write, or modify `D:\Carafe` or hardcode personal Windows paths.
Personal instructions, machine-specific configuration, and credentials stay outside tracked project files.

## CAR-10 [HARD FAIL] — Log Budget & Honest Checks

The active Autorun runtime log and its per-game mirror share a 512 MiB default budget verified by `make -C runtime log-budget-test`.
App verification uses `npm run check` from `app/` (formatting, clippy, Rust tests, TypeScript check) and `node tools/check-governance.mjs` from the repository root.
Missing or unavailable checks MUST report an error, never a pass.
