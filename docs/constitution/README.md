# Carafe Constitution

The repository constitution is organized in three layers:

1. **Root map:** [AGENTS.md](../../AGENTS.md) (priority hierarchy, core axioms, routing table, verified checks).
2. **Domain codices:** [00-core.md](00-core.md) (`CORE-01..CORE-10`) and [01-carafe.md](01-carafe.md) (`CAR-01..CAR-10`).
3. **Mechanical gates & waivers:** `tools/check-governance.mjs`, `.agents/hooks/carafe-guard.mjs`, `.githooks/pre-commit`, and [waivers.json](waivers.json).

## Codices Index

| Codex | Rule ID Range | Count | Scope |
| --- | --- | --- | --- |
| [00-core.md](00-core.md) | `CORE-01..CORE-10` | 10 | Universal architecture, style, zero comments, ownership, governance |
| [01-carafe.md](01-carafe.md) | `CAR-01..CAR-10` | 10 | Layered Tauri/Rust/React app, bindings, keys, staging, containers |

Total: **20 rules**.

## Related Project Documents

| Subject | Document |
| --- | --- |
| Overview & milestones | [README.md](../../README.md), [ROADMAP.md](../../ROADMAP.md) |
| Documentation guide | [docs/README.md](../README.md) |
| Development & architecture | [docs/development.md](../development.md) |
| App agent signpost | [app/AGENTS.md](../../app/AGENTS.md) |

## Waiver Protocol

All rare exceptions MUST be recorded in [waivers.json](waivers.json) conforming to [waivers.schema.json](waivers.schema.json).
An expired waiver (`expires_date < today UTC`) is a **HARD FAIL**.
