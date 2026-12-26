# 00 — Unified Carafe Core Constitution (CORE-01..CORE-10)

`core_version: 1.0.0`

This document is the canonical, platform-independent engineering core shared across repositories.
Domain rules live in repository-specific codices alongside this file.

## Priority Hierarchy

1. **Correctness & Safety**
2. **Target Reality & Performance**
3. **Simplicity & Longevity**

## CORE-01 [HARD FAIL] — Clean Architecture & Acyclic DAG

Dependencies MUST point strictly inward along a documented acyclic graph.
Modules MUST NOT reach into another module's internals.
Shared services remain open for extension and closed for modification.
Dead layers, placeholder stubs, and redundant pass-through wrappers are forbidden.

## CORE-02 [RATCHET] — Complexity & Style Limits

Enforce tight human- and agent-readable bounds:

- Function body length: `<= 60` lines.
- Control-flow nesting depth: `<= 3` (counting `else {` as a nesting level; excluding aggregate initializers and single-expression lambdas).
- Parameter count: `<= 5`.
- File length: `<= 500` lines for `.cpp`/`.hpp`/`.h`, `<= 250` lines for `include/**/*.hpp`, `<= 400` lines for `.mjs`.
- Meaningful domain names and zero unexplained magic numbers.

Legacy files are governed by strict numeric excess ratchets; all new files MUST comply with zero baseline entries.

## CORE-03 [HARD FAIL] — Zero Ordinary Comments

Ordinary inline and block comments (`//`, `/* */`, `#` except `#!/bin/sh` on line 1 of POSIX shell scripts, and `<!-- -->` in HTML/XML/Markdown-embedded markup) are strictly forbidden across source code, scripts, build files, TOML, YAML, and configs.
Explain contracts through naming, types, structure, and dedicated documentation files.

## CORE-04 [HARD FAIL] — Honest Errors, Oracles & Resource Ownership

Never silently swallow errors or turn missing verification into a pass.
Every critical return value MUST be checked.
Every resource has one explicit owner (RAII wrapper or complete rollback on every error branch).
Unavailable oracles or missing baselines MUST report an error, never `pass`.

## CORE-05 [HARD FAIL] — Proof at the Real Boundary

Author and judge are separate roles; self-grading is forbidden.
Compilation does not prove runtime behavior, and mocks do not prove target-environment behavior.
Public production APIs MUST NOT accept test-only parameters or backdoors.
Experiments verify hypotheses and are never delivered as final production code.

## CORE-06 [HARD FAIL] — Machine-Readable Checker Diagnostics

Every repository checker MUST emit diagnostics in the uniform format:

`file:line: [RULE-ID] reason -> fix`

Checkers MUST exit with a non-zero status code when any violation is found.

## CORE-07 [HARD FAIL] — Git Hygiene, EOL & Zero Secrets

Maintain `.gitattributes` enforcing LF with trailing newline for text files and binary/patch preservation.
Commits use single-line English Conventional Commits (`type(scope): description`).
Zero secrets, console keys, firmware, game binaries, personal filesystem paths, or root snapshot dumps (`source_*.txt`, `*.bak`) may be committed.

## CORE-08 [HARD FAIL] — Immutable Governance & Anti-Weakening Lock

Protected governance files MUST NOT be edited during autonomous coding tasks without explicit owner authorization in a dedicated governance task:

- `AGENTS.md`, `**/AGENTS.md`
- `docs/constitution/**` (including `waivers.json`, `waivers.schema.json`, `constitution-core.lock.json`)
- `.agents/hooks.json`, `.agents/hooks/**`
- `.githooks/**`
- `tools/check-governance.*`, `tools/check-probe-quality.*`, `tools/lib/**`
- `tools/quality-baseline.json` (strict monotonic improvement only)
- `tools/linters/**`
- `.github/CODEOWNERS`, `.github/workflows/**`

Root `AGENTS.md` stays `<= 95` lines; nested `AGENTS.md` signposts stay `<= 12` lines.
`tools/quality-baseline.json` may only monotonically decrease or remove entries; weakening or dropping required limits is forbidden even when `--allow-governance` is passed without `CARAFE_GOVERNANCE_UNLOCK=1`.

## CORE-09 [HARD FAIL] — Expiring Waiver Protocol

Silent inline warning or lint bypasses are forbidden.
Rare exceptions MUST be recorded in `docs/constitution/waivers.json` conforming to `docs/constitution/waivers.schema.json`, with `rule_id`, `path`, `reason`, `expires_phase`, `approved_by`, and optional ISO `expires_date`.
An expired waiver (`expires_date < today UTC`) is a **HARD FAIL**.

## CORE-10 [HARD FAIL] — Factory Immunity

Every escaped defect, regression, or policy failure MUST close its root cause AND add a mechanical test, linter rule, or check so the failure class cannot recur.
