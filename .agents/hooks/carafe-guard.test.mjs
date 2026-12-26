import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  evaluatePreInvocation,
  evaluatePreToolUse,
  evaluateStop,
} from "./carafe-guard.mjs";

const GAMES_TARGET = ["D:", "Carafe", "games", "test.bin"].join("/");

test("PreToolUse blocks protected governance writes and personal games folder", () => {
  const repoRoot = process.cwd();
  const gov = evaluatePreToolUse(
    { toolCall: { name: "write_file", args: { Path: path.join(repoRoot, "AGENTS.md") } } },
    repoRoot,
  );
  assert.equal(gov.decision, "deny");

  const games = evaluatePreToolUse(
    { toolCall: { name: "write_file", args: { Path: GAMES_TARGET } } },
    repoRoot,
  );
  assert.equal(games.decision, "deny");

  const ok = evaluatePreToolUse(
    { toolCall: { name: "write_file", args: { Path: path.join(repoRoot, "app", "crates", "carafe-core", "src", "lib.rs") } } },
    repoRoot,
  );
  assert.equal(ok.decision, undefined);
});

test("PreToolUse blocks git push, protected shell writes, and pwsh backslash continuation", () => {
  const repoRoot = process.cwd();
  assert.equal(
    evaluatePreToolUse({ toolCall: { name: "run_command", args: { CommandLine: "git push origin main" } } }, repoRoot).decision,
    "deny",
  );
  assert.equal(
    evaluatePreToolUse({ toolCall: { name: "run_command", args: { CommandLine: "rm AGENTS.md" } } }, repoRoot).decision,
    "deny",
  );
  assert.equal(
    evaluatePreToolUse(
      { toolCall: { name: "run_command", args: { CommandLine: "echo hi \\\nworld" } } },
      repoRoot,
      { platform: "win32" },
    ).decision,
    "deny",
  );
});

test("PreInvocation injects constitution anchor every 25 steps", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "carafe-hook-"));
  const first = evaluatePreInvocation({ artifactDirectoryPath: tmp, conversationId: "c1", initialNumSteps: 10 });
  assert.deepEqual(first, {});
  const hit = evaluatePreInvocation({ artifactDirectoryPath: tmp, conversationId: "c1", initialNumSteps: 25 });
  assert.equal(hit.injectSteps.length, 1);
  assert.ok(hit.injectSteps[0].systemMessage.systemMessage.includes("[Carafe Constitution Anchor]"));
  const skip = evaluatePreInvocation({ artifactDirectoryPath: tmp, conversationId: "c1", initialNumSteps: 30 });
  assert.deepEqual(skip, {});
});

test("Stop runs governance --working-tree checker", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "carafe-stop-"));
  fs.mkdirSync(path.join(tmp, "tools"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "tools", "check-governance.mjs"),
    "if (process.argv.includes('--working-tree')) { console.error('gov fail'); process.exit(1); }\n",
    "utf8",
  );
  const res = evaluateStop({}, tmp);
  assert.equal(res.decision, "continue");
  assert.ok(res.reason.includes("gov fail"));
});
