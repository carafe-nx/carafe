import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  listGovernanceFiles,
  validateGovernanceLineEndings,
  validateMarkdownLinks,
  validateSecretsInFiles,
} from "./lib/governance-content.mjs";
import {
  compareBaselineMonotonic,
  formatDiagnostic,
  isPlainObject,
  isProtectedGovernancePath,
  isQualityBaselinePath,
  normalizeRepoPath,
} from "./lib/governance-paths.mjs";

const ROOT_AGENTS_MAX_LINES = 95;
const NESTED_AGENTS_MAX_LINES = 12;
const EXPECTED_SCHEMA_VERSION = 1;
const GIT_TIMEOUT_MS = 10000;

const RULE_ID_FORMAT = /^(CORE|CAR)-[0-9]{2}$/;
const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const CODEX_FILE_FORMAT = /^0[01]-.+\.md$/;
const RULE_HEADING_PATTERN = /^##\s+((?:CORE|CAR)-[0-9]{2})\b/gm;

const ROOT_ALLOWED_KEYS = new Set(["schema_version", "waivers"]);
const WAIVER_REQUIRED_KEYS = ["rule_id", "path", "reason", "expires_phase", "approved_by"];
const WAIVER_ALLOWED_KEYS = new Set([...WAIVER_REQUIRED_KEYS, "expires_date"]);
const SKIP_DIRS = new Set([".git", "node_modules", "build", "out", "target", "external"]);

function runGit(repoRoot, args) {
  return execFileSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: GIT_TIMEOUT_MS,
  });
}

function isValidIsoDate(dateString) {
  if (!DATE_FORMAT.test(dateString)) {
    return false;
  }
  const parsed = new Date(`${dateString}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateString;
}

function countLines(content) {
  if (content.length === 0) {
    return 0;
  }
  const trimmed = content.endsWith("\n") ? content.slice(0, -1) : content;
  return trimmed.length === 0 ? 0 : trimmed.split(/\r?\n/).length;
}

function readJsonFile(filePath, relativeFile, errors) {
  if (!fs.existsSync(filePath)) {
    errors.push(formatDiagnostic(relativeFile, 1, "CORE-08", "Required file is missing", `Create ${relativeFile}`));
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    errors.push(formatDiagnostic(relativeFile, 1, "CORE-08", `Invalid JSON: ${message}`, `Fix JSON syntax in ${relativeFile}`));
    return null;
  }
}

export function collectConstitutionRuleIds(repoRoot) {
  const constitutionDir = path.join(repoRoot, "docs", "constitution");
  const ruleIds = new Set();
  if (!fs.existsSync(constitutionDir)) {
    return ruleIds;
  }
  for (const entry of fs.readdirSync(constitutionDir)) {
    if (!CODEX_FILE_FORMAT.test(entry)) {
      continue;
    }
    const content = fs.readFileSync(path.join(constitutionDir, entry), "utf8");
    RULE_HEADING_PATTERN.lastIndex = 0;
    let match = RULE_HEADING_PATTERN.exec(content);
    while (match !== null) {
      ruleIds.add(match[1]);
      match = RULE_HEADING_PATTERN.exec(content);
    }
  }
  return ruleIds;
}

export function validateCoreLock(repoRoot) {
  const errors = [];
  const lockRel = "docs/constitution/constitution-core.lock.json";
  const lock = readJsonFile(path.join(repoRoot, lockRel), lockRel, errors);
  if (!lock) {
    return errors;
  }
  const coreRel = typeof lock.core_file === "string" ? lock.core_file : "docs/constitution/00-core.md";
  const corePath = path.join(repoRoot, coreRel);
  if (!fs.existsSync(corePath)) {
    errors.push(formatDiagnostic(coreRel, 1, "CORE-08", "Core constitution file is missing", `Restore ${coreRel}`));
    return errors;
  }
  if (lock.schema_version !== EXPECTED_SCHEMA_VERSION || typeof lock.sha256 !== "string") {
    errors.push(formatDiagnostic(lockRel, 1, "CORE-08", "Invalid core lockfile schema", `Set schema_version=1 and sha256 in ${lockRel}`));
    return errors;
  }
  const raw = fs.readFileSync(corePath, "utf8").replaceAll("\r\n", "\n");
  const digest = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
  if (digest !== lock.sha256) {
    errors.push(formatDiagnostic(lockRel, 1, "CORE-08", `Core SHA-256 mismatch (got ${digest})`, "Update lockfile only in an approved governance task"));
  }
  return errors;
}

function validateWaiverEntry(entry, index, ctx) {
  const file = "docs/constitution/waivers.json";
  const prefix = `waivers[${index}]`;
  if (!isPlainObject(entry)) {
    ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix} must be an object`, "Use a valid waiver object"));
    return;
  }
  for (const key of Object.keys(entry)) {
    if (!WAIVER_ALLOWED_KEYS.has(key)) {
      ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix} has unknown field '${key}'`, "Remove unknown property"));
    }
  }
  for (const key of WAIVER_REQUIRED_KEYS) {
    if (typeof entry[key] !== "string" || entry[key].trim().length === 0) {
      ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix}.${key} must be a non-empty string`, `Set '${key}'`));
    }
  }
  validateWaiverSemantics(entry, prefix, ctx);
}

function validateWaiverSemantics(entry, prefix, ctx) {
  const file = "docs/constitution/waivers.json";
  const ruleId = entry.rule_id;
  if (typeof ruleId === "string" && ruleId.trim().length > 0) {
    if (!RULE_ID_FORMAT.test(ruleId)) {
      ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix}.rule_id '${ruleId}' is invalid`, "Use CORE-XX or CAR-XX"));
    } else if (!ctx.validRuleIds.has(ruleId)) {
      ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix}.rule_id '${ruleId}' not found`, "Reference an existing rule"));
    }
  }
  if (typeof ruleId === "string" && typeof entry.path === "string") {
    const pairKey = `${ruleId}::${normalizeRepoPath(entry.path)}`;
    if (ctx.seenPairs.has(pairKey)) {
      ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix} duplicates waiver ${pairKey}`, "Merge duplicate entries"));
    } else {
      ctx.seenPairs.add(pairKey);
    }
  }
  validateWaiverExpiry(entry, prefix, ctx);
}

function validateWaiverExpiry(entry, prefix, ctx) {
  if (!Object.hasOwn(entry, "expires_date")) {
    return;
  }
  const file = "docs/constitution/waivers.json";
  const expiresDate = entry.expires_date;
  if (typeof expiresDate !== "string" || !isValidIsoDate(expiresDate)) {
    ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix}.expires_date must be YYYY-MM-DD`, "Fix expires_date"));
  } else if (expiresDate < ctx.todayUtc) {
    ctx.errors.push(formatDiagnostic(file, 1, "CORE-09", `${prefix} expired on ${expiresDate}`, "Remove waiver or fix violation"));
  }
}

export function validateWaivers(repoRoot, options = {}) {
  const errors = [];
  const todayUtc = options.todayUtc ?? new Date().toISOString().slice(0, 10);
  const schemaRel = "docs/constitution/waivers.schema.json";
  const waiversRel = "docs/constitution/waivers.json";
  const schema = readJsonFile(path.join(repoRoot, schemaRel), schemaRel, errors);
  const data = readJsonFile(path.join(repoRoot, waiversRel), waiversRel, errors);
  if (!schema || !data) {
    return errors;
  }
  if (!isPlainObject(data)) {
    errors.push(formatDiagnostic(waiversRel, 1, "CORE-09", "Root value must be an object", "Match waivers.schema.json"));
    return errors;
  }
  for (const key of Object.keys(data)) {
    if (!ROOT_ALLOWED_KEYS.has(key)) {
      errors.push(formatDiagnostic(waiversRel, 1, "CORE-09", `Unknown root field '${key}'`, "Remove unknown property"));
    }
  }
  if (data.schema_version !== EXPECTED_SCHEMA_VERSION || !Array.isArray(data.waivers)) {
    errors.push(formatDiagnostic(waiversRel, 1, "CORE-09", "Invalid schema_version or waivers array", "Set schema_version=1 and waivers=[]"));
    return errors;
  }
  const ctx = { errors, validRuleIds: collectConstitutionRuleIds(repoRoot), seenPairs: new Set(), todayUtc };
  data.waivers.forEach((entry, index) => validateWaiverEntry(entry, index, ctx));
  return errors;
}

function collectAgentsFiles(dirPath, repoRoot, results) {
  if (!fs.existsSync(dirPath)) {
    return;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        collectAgentsFiles(fullPath, repoRoot, results);
      }
      continue;
    }
    if (entry.isFile() && entry.name.toLowerCase() === "agents.md") {
      results.push({ fullPath, relative: normalizeRepoPath(path.relative(repoRoot, fullPath)) });
    }
  }
}

export function validateAgentsLineLimits(repoRoot) {
  const errors = [];
  const agentsFiles = [];
  collectAgentsFiles(repoRoot, repoRoot, agentsFiles);
  for (const fileInfo of agentsFiles) {
    const content = fs.readFileSync(fileInfo.fullPath, "utf8");
    if (content.includes("\r\n")) {
      errors.push(formatDiagnostic(fileInfo.relative, 1, "CORE-07", "CRLF line endings in AGENTS.md", "Convert file to LF"));
    }
    const lineCount = countLines(content);
    const maxLines = fileInfo.relative.toLowerCase() === "agents.md" ? ROOT_AGENTS_MAX_LINES : NESTED_AGENTS_MAX_LINES;
    if (lineCount > maxLines) {
      errors.push(formatDiagnostic(fileInfo.relative, maxLines + 1, "CORE-08", `AGENTS.md has ${lineCount} lines (limit ${maxLines})`, `Trim to <= ${maxLines} lines`));
    }
  }
  return errors;
}

function readGitJson(repoRoot, spec) {
  try {
    const raw = runGit(repoRoot, ["show", spec]);
    return { exists: true, data: JSON.parse(raw) };
  } catch {
    return { exists: false, data: null };
  }
}

function checkBaselineChange(repoRoot, baseRef, useStaged) {
  const rel = "tools/quality-baseline.json";
  const prev = readGitJson(repoRoot, `${baseRef}:${rel}`);
  if (!prev.exists) {
    return [];
  }
  let nextData = null;
  try {
    const nextRaw = useStaged
      ? runGit(repoRoot, ["show", `:${rel}`])
      : fs.readFileSync(path.join(repoRoot, rel), "utf8");
    nextData = JSON.parse(nextRaw);
  } catch {
    return [formatDiagnostic(rel, 1, "CORE-08", "Baseline file deleted or invalid JSON", "Restore valid quality-baseline.json")];
  }
  const result = compareBaselineMonotonic(prev.data, nextData);
  return result.errors.map((err) => formatDiagnostic(rel, 1, "CORE-08", `Baseline regression: ${err}`, "Only monotonic improvements are allowed"));
}

function splitLines(raw) {
  return raw.split(/\r?\n/).map((line) => normalizeRepoPath(line.trim())).filter((line) => line.length > 0);
}

function evaluateChangedFiles(repoRoot, changedFiles, baseRef, options) {
  const unlock = process.env.CARAFE_GOVERNANCE_UNLOCK === "1";
  const allowGov = options.allowGovernance === true || unlock;
  const errors = [];
  for (const file of changedFiles) {
    if (!isProtectedGovernancePath(file)) {
      continue;
    }
    if (isQualityBaselinePath(file)) {
      if (!unlock) {
        errors.push(...checkBaselineChange(repoRoot, baseRef, options.staged === true));
      }
      continue;
    }
    if (!allowGov) {
      errors.push(formatDiagnostic(file, 1, "CORE-08", "Protected governance file modified", "Revert or pass --allow-governance with owner approval"));
    }
  }
  return errors;
}

export function validateDiffBase(repoRoot, diffBase, options = {}) {
  let output = "";
  try {
    output = runGit(repoRoot, ["diff", "--no-renames", "--name-only", `${diffBase}...HEAD`]);
  } catch {
    try {
      output = runGit(repoRoot, ["diff", "--no-renames", "--name-only", `${diffBase}..HEAD`]);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return [formatDiagnostic(".", 1, "CORE-08", `Unable to diff against '${diffBase}': ${msg}`, "Pass a valid --diff-base ref")];
    }
  }
  return evaluateChangedFiles(repoRoot, splitLines(output), diffBase, options);
}

export function validateStagedChanges(repoRoot, options = {}) {
  let output = "";
  try {
    output = runGit(repoRoot, ["diff", "--cached", "--no-renames", "--name-only"]);
  } catch {
    return [];
  }
  const stagedFiles = splitLines(output);
  return [
    ...evaluateChangedFiles(repoRoot, stagedFiles, "HEAD", { ...options, staged: true }),
    ...validateSecretsInFiles(repoRoot, stagedFiles),
  ];
}

export function validateWorkingTreeChanges(repoRoot, options = {}) {
  const files = new Set();
  for (const args of [
    ["diff", "--no-renames", "--name-only", "HEAD"],
    ["diff", "--cached", "--no-renames", "--name-only"],
    ["ls-files", "--others", "--exclude-standard"],
  ]) {
    try {
      for (const file of splitLines(runGit(repoRoot, args))) {
        files.add(file);
      }
    } catch {
      continue;
    }
  }
  return evaluateChangedFiles(repoRoot, [...files], "HEAD", { ...options, staged: false });
}

export function parseCliArgs(argv) {
  const result = { diffBase: null, staged: false, workingTree: false, allowGovernance: false, repoRoot: process.cwd() };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--diff-base" && i + 1 < argv.length) result.diffBase = argv[++i];
    else if (arg === "--repo-root" && i + 1 < argv.length) result.repoRoot = path.resolve(argv[++i]);
    else if (arg === "--staged") result.staged = true;
    else if (arg === "--working-tree") result.workingTree = true;
    else if (arg === "--allow-governance") result.allowGovernance = true;
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }
  return result;
}

export function runGovernanceChecks(repoRoot, options = {}) {
  const errors = [
    ...validateCoreLock(repoRoot),
    ...validateWaivers(repoRoot, options),
    ...validateAgentsLineLimits(repoRoot),
    ...validateGovernanceLineEndings(repoRoot),
    ...validateMarkdownLinks(repoRoot),
    ...validateSecretsInFiles(repoRoot, listGovernanceFiles(repoRoot)),
  ];
  if (options.diffBase) {
    errors.push(...validateDiffBase(repoRoot, options.diffBase, options));
  }
  if (options.staged) {
    errors.push(...validateStagedChanges(repoRoot, options));
  }
  if (options.workingTree) {
    errors.push(...validateWorkingTreeChanges(repoRoot, options));
  }
  return errors;
}

function main() {
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${formatDiagnostic("tools/check-governance.mjs", 1, "CORE-08", msg, "Pass valid CLI flags")}\n`);
    process.exit(1);
  }
  const errors = runGovernanceChecks(args.repoRoot, args);
  if (errors.length > 0) {
    errors.forEach((line) => process.stderr.write(`${line}\n`));
    process.exit(1);
  }
  process.stdout.write("governance check: OK\n");
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  main();
}
