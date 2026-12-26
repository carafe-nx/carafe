# Carafe Constitution Map

Read this map first, then open only the constitution and documentation required for your task.
For work under `app/`, also read [app/AGENTS.md](app/AGENTS.md).

## Priority Hierarchy

When rules conflict, resolve in strict descending order:

1. Correctness & Safety
2. Target Reality & Performance
3. Simplicity & Longevity

## Core Axioms

- **01.** Inward dependencies only: `ui` → `carafe-desktop` → adapters → `carafe-core`; `carafe-core` stays pure.
- **02.** Rust Edition 2024, clean clippy/fmt, `thiserror` + `?`; `unsafe` denied except `carafe-mtp/src/wpd.rs`.
- **03.** Generated bindings (`app/ui/src/shared/api/bindings/`) change only via `cargo test`.
- **04.** `prod.keys` stays in memory; zero firmware, games, NSPs, or console keys in git.
- **05.** Runtime and hacBrewPack build only in Docker containers; never edit `external/` directly.
- **06.** Atomic runtime staging and SHA-256 verification for release archives.
- **07.** Zero ordinary comments (`CORE-03`); functions `<= 60` lines, `.mjs` files `<= 400` lines, nesting `<= 3`, params `<= 5`.
- **08.** Never touch `D:\Carafe`; keep personal config and credentials outside tracked files.

## Immutable Governance Notice (CORE-08)

`AGENTS.md`, `**/AGENTS.md`, `docs/constitution/**` (including `waivers.json`, `waivers.schema.json`, `constitution-core.lock.json`), `.agents/hooks.json`, `.agents/hooks/**`, `.githooks/**`, `tools/check-governance.*`, `tools/lib/**`, `tools/quality-baseline.json`, `tools/linters/**`, `.github/CODEOWNERS`, and `.github/workflows/**` are protected governance files.
Autonomous tasks MUST NOT edit them without explicit owner authorization in a dedicated governance task.

## Progressive Disclosure Routing Table

| Work Area | Required Reading |
| --- | --- |
| Universal core (`CORE-01..CORE-10`) | [docs/constitution/00-core.md](docs/constitution/00-core.md) |
| Carafe domain rules (`CAR-01..CAR-10`) | [docs/constitution/01-carafe.md](docs/constitution/01-carafe.md) |
| Constitution index & waivers | [docs/constitution/README.md](docs/constitution/README.md) |
| Layout, container builds, app conventions | [docs/development.md](docs/development.md) |
| App signpost | [app/AGENTS.md](app/AGENTS.md) |
| Documentation rules | [docs/README.md](docs/README.md) |
| Project skills | [.agents/skills/](.agents/skills/) (`feature-kickoff`, `release-notes`) |

## Verified Local Checks

```sh
node tools/check-governance.mjs
node --test tools/check-governance.test.mjs .agents/hooks/carafe-guard.test.mjs
```

From `app/`: `npm run check` runs formatting, clippy, Rust tests, and TypeScript check.
Runtime log budget: `make -C runtime log-budget-test`.

## Git & Repository Hygiene

- Line endings: LF with trailing newline; patches stored byte for byte (`.gitattributes`).
- Commits: Conventional Commits, one English line (`type(scope): description`).
- Never commit secrets, keys, firmware, games, NSPs, or personal paths.
