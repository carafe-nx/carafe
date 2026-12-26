import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  validateGovernanceLineEndings,
  validateMarkdownLinks,
  validateSecretsInFiles,
} from "./lib/governance-content.mjs";
import {
  compareBaselineMonotonic,
  isProtectedGovernancePath,
} from "./lib/governance-paths.mjs";
import {
  runGovernanceChecks,
  validateAgentsLineLimits,
  validateCoreLock,
  validateWaivers,
} from "./check-governance.mjs";

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "carafe-gov-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
  const coreContent = "# Core\n\n## CORE-08 [HARD FAIL] — Lock\n";
  const carafeContent = "# Carafe\n\n## CAR-02 [HARD FAIL] — Rust\n";
  fs.mkdirSync(path.join(dir, "docs", "constitution"), { recursive: true });
  fs.mkdirSync(path.join(dir, "tools"), { recursive: true });
  fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Map\n\n[Core](docs/constitution/00-core.md)\n", "utf8");
  fs.writeFileSync(path.join(dir, "docs", "constitution", "00-core.md"), coreContent, "utf8");
  fs.writeFileSync(path.join(dir, "docs", "constitution", "01-carafe.md"), carafeContent, "utf8");
  const digest = crypto.createHash("sha256").update(coreContent, "utf8").digest("hex");
  fs.writeFileSync(
    path.join(dir, "docs", "constitution", "constitution-core.lock.json"),
    `${JSON.stringify({ schema_version: 1, core_version: "1.0.0", core_file: "docs/constitution/00-core.md", sha256: digest }, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "docs", "constitution", "waivers.json"),
    `${JSON.stringify({ schema_version: 1, waivers: [] }, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "docs", "constitution", "waivers.schema.json"),
    `${JSON.stringify({ type: "object" }, null, 2)}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "tools", "quality-baseline.json"),
    `${JSON.stringify({ schema_version: 1, limits: { max_issues: 10 }, files: { "app/a.rs": { file_excess_lines: 10 } } }, null, 2)}\n`,
    "utf8",
  );
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["commit", "-q", "-m", "chore: init"], { cwd: dir });
  return dir;
}

test("isProtectedGovernancePath covers CORE-08 files", () => {
  assert.equal(isProtectedGovernancePath("AGENTS.md"), true);
  assert.equal(isProtectedGovernancePath("app/AGENTS.md"), true);
  assert.equal(isProtectedGovernancePath("docs/constitution/00-core.md"), true);
  assert.equal(isProtectedGovernancePath("docs/constitution/01-carafe.md"), true);
  assert.equal(isProtectedGovernancePath("tools/quality-baseline.json"), true);
  assert.equal(isProtectedGovernancePath("tools/lib/governance-paths.mjs"), true);
  assert.equal(isProtectedGovernancePath(".github/workflows/governance-and-security.yml"), true);
  assert.equal(isProtectedGovernancePath("app/crates/carafe-core/src/lib.rs"), false);
});

test("compareBaselineMonotonic rejects regressions and allows decreases", () => {
  const prev = { schema_version: 1, limits: { max_issues: 10 }, files: { "a.rs": { file_excess_lines: 10 } } };
  assert.equal(compareBaselineMonotonic(prev, { schema_version: 1, limits: { max_issues: 11 }, files: {} }).ok, false);
  assert.equal(compareBaselineMonotonic(prev, { schema_version: 1, limits: {}, files: {} }).ok, false);
  assert.equal(compareBaselineMonotonic(prev, { schema_version: 1, limits: { max_issues: 9 }, files: { "a.rs": { file_excess_lines: 5 } } }).ok, true);
  assert.equal(compareBaselineMonotonic(prev, { schema_version: 1, limits: { max_issues: 10 }, files: {} }).ok, true);
});

test("validateCoreLock catches modified 00-core.md", () => {
  const dir = makeTempRepo();
  assert.equal(validateCoreLock(dir).length, 0);
  fs.appendFileSync(path.join(dir, "docs", "constitution", "00-core.md"), "tamper\n", "utf8");
  assert.ok(validateCoreLock(dir).some((e) => e.includes("SHA-256 mismatch")));
});

test("validateWaivers rejects expired waiver and unknown rule id", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(
    path.join(dir, "docs", "constitution", "waivers.json"),
    `${JSON.stringify({
      schema_version: 1,
      waivers: [{
        rule_id: "CAR-02",
        path: "app/crates/carafe-core/src/lib.rs",
        reason: "legacy",
        expires_phase: "step2",
        approved_by: "owner",
        expires_date: "2020-01-01",
      }],
    })}\n`,
    "utf8",
  );
  const errors = validateWaivers(dir, { todayUtc: "2026-12-26" });
  assert.ok(errors.some((e) => e.includes("expired on 2020-01-01")));
});

test("validateAgentsLineLimits, markdown links, CRLF, and secrets are enforced", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Map\r\n[Missing](docs/nope.md)\r\n", "utf8");
  assert.ok(validateAgentsLineLimits(dir).some((e) => e.includes("CRLF")));
  assert.ok(validateGovernanceLineEndings(dir).some((e) => e.includes("CR/CRLF")));
  assert.ok(validateMarkdownLinks(dir).some((e) => e.includes("docs/nope.md")));

  const leakFile = "sample.txt";
  const fakeKey = `${"header_key"} = ${"a".repeat(32)}\n`;
  fs.writeFileSync(path.join(dir, leakFile), fakeKey, "utf8");
  assert.ok(validateSecretsInFiles(dir, [leakFile]).some((e) => e.includes("nintendo-switch-key-material")));
});

test("working-tree mode checks governance edits and baseline monotonicity", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Updated Map\n", "utf8");
  assert.ok(runGovernanceChecks(dir, { workingTree: true }).some((e) => e.includes("AGENTS.md")));

  fs.writeFileSync(
    path.join(dir, "tools", "quality-baseline.json"),
    `${JSON.stringify({ schema_version: 1, limits: { max_issues: 9 }, files: {} }, null, 2)}\n`,
    "utf8",
  );
  assert.equal(runGovernanceChecks(dir, { workingTree: true, allowGovernance: true }).length, 0);

  fs.writeFileSync(
    path.join(dir, "tools", "quality-baseline.json"),
    `${JSON.stringify({ schema_version: 1, limits: { max_issues: 15 }, files: {} }, null, 2)}\n`,
    "utf8",
  );
  assert.ok(runGovernanceChecks(dir, { workingTree: true, allowGovernance: true }).some((e) => e.includes("Baseline regression")));
});
