import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareBaselineMonotonic,
  isProtectedGovernancePath,
  isQualityBaselinePath,
  normalizeRepoPath,
} from "../../tools/lib/governance-paths.mjs";

const STATE_RELATIVE_PATH = path.join("scratch", ".carafe_hook_state.json");
const PRE_INVOCATION_STEP_INTERVAL = 25;
const MAX_CHECK_OUTPUT_CHARS = 2000;
const GIT_TIMEOUT_MS = 5000;
const CHECK_TIMEOUT_MS = 20000;
const PERSONAL_GAMES_DIR = ["d:", "carafe"].join("/");

const WRITE_CMD_REGEX = /(?:^|\s)(?:rm|del|erase|rmdir|mv|move|cp|copy|touch|tee|truncate|chmod|chown|set-content|add-content|out-file|remove-item|move-item|copy-item|rename-item|new-item|clear-content)(?:\.exe)?\b/i;
const GIT_MUTATION_REGEX = /(?:^|\s)git(?:\.exe)?\s+(?:[^\n]*\s)?(?:checkout|restore|reset|rm|mv|clean|apply|revert)\b/i;
const SCRIPT_WRITE_REGEX = /(?:writeFile|writeFileSync|appendFile|unlink|unlinkSync|rmSync|write_text|write_bytes|open\s*\([^)]*['"][wa+])/i;
const REDIRECT_REGEX = /(?:>>|>)/;
const SAFE_FLAG_REGEX = /(^|\s)(?:--spec|--body|--text|--comment|--prompt|--title|--message|--subject|--reason|-m)(?:=|\s+)(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^\s;|&]+)/g;
const GIT_VALUE_FLAGS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--exec-path"]);

const MICRO_ANCHOR_TEXT = [
  "[Carafe Constitution Anchor]",
  "Priorities: 1. Correctness & Safety > 2. Target Reality & Performance > 3. Simplicity.",
  "CORE-08 lock: never edit protected governance paths or weaken tools/quality-baseline.json.",
  "Zero ordinary comments (CORE-03); keep functions <= 60 lines, .mjs <= 400 lines, nesting <= 3, params <= 5.",
  "Run node tools/check-governance.mjs before finishing.",
].join("\n");

function runGit(repoRoot, args) {
  return execFileSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: GIT_TIMEOUT_MS,
  }).trim();
}

function isUnlocked() {
  return process.env.CARAFE_GOVERNANCE_UNLOCK === "1";
}

function normalizeAgainstRepo(inputPath, repoRoot) {
  if (typeof inputPath !== "string" || inputPath.trim().length === 0) {
    return "";
  }
  const trimmed = inputPath.trim();
  const isAbs = path.isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed);
  if (!repoRoot) {
    return normalizeRepoPath(trimmed);
  }
  const resolvedRoot = path.resolve(repoRoot);
  const resolvedTarget = isAbs ? path.resolve(trimmed) : path.resolve(resolvedRoot, trimmed);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    return "";
  }
  return normalizeRepoPath(rel);
}

function isPersonalGamesPath(inputPath) {
  if (typeof inputPath !== "string") {
    return false;
  }
  const norm = inputPath.replaceAll("\\", "/").toLowerCase();
  return norm === PERSONAL_GAMES_DIR || norm.startsWith(`${PERSONAL_GAMES_DIR}/`);
}

function isMonotonicBaselineWrite(args, repoRoot) {
  if (typeof args.Content !== "string") {
    return false;
  }
  let headRaw = "";
  try {
    headRaw = runGit(repoRoot, ["show", "HEAD:tools/quality-baseline.json"]);
  } catch {
    return false;
  }
  try {
    const prev = JSON.parse(headRaw);
    const next = JSON.parse(args.Content);
    return compareBaselineMonotonic(prev, next).ok;
  } catch {
    return false;
  }
}

function evaluateWriteTool(args, repoRoot) {
  const targetPath = args.Path ?? args.path ?? args.TargetFile ?? "";
  if (isPersonalGamesPath(targetPath)) {
    return {
      decision: "deny",
      reason: "[CAR-09] Writes to the owner's personal games directory are forbidden.",
    };
  }
  const relative = normalizeAgainstRepo(targetPath, repoRoot);
  if (!isProtectedGovernancePath(relative) || isUnlocked()) {
    return {};
  }
  if (isQualityBaselinePath(relative) && isMonotonicBaselineWrite(args, repoRoot)) {
    return {};
  }
  return {
    decision: "deny",
    reason: `[CORE-08] Protected governance file cannot be modified: ${relative}`,
  };
}

export function hasUnquotedBashLineContinuation(commandLine) {
  if (typeof commandLine !== "string" || !commandLine.includes("\n")) {
    return false;
  }
  let quote = null;
  for (let i = 0; i < commandLine.length; i += 1) {
    const ch = commandLine[i];
    if (quote !== null) {
      if (quote === '"' && ch === "`") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "\\" && (commandLine[i + 1] === "\n" || commandLine[i + 1] === "\r")) {
      return true;
    }
  }
  return false;
}

function isGitPushSegment(segment) {
  const tokens = segment.match(/(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|\S+)/g);
  if (!tokens) {
    return false;
  }
  const gitIdx = tokens.findIndex((tok) => {
    const base = path.basename(tok.replace(/^['"]|['"]$/g, "")).toLowerCase();
    return base === "git" || base === "git.exe";
  });
  if (gitIdx < 0) {
    return false;
  }
  for (let i = gitIdx + 1; i < tokens.length; i += 1) {
    const tok = tokens[i].replace(/^['"]|['"]$/g, "");
    if (GIT_VALUE_FLAGS.has(tok)) {
      i += 1;
    } else if (!tok.startsWith("-")) {
      return tok.toLowerCase() === "push";
    }
  }
  return false;
}

function segmentMayWrite(segment) {
  return REDIRECT_REGEX.test(segment)
    || WRITE_CMD_REGEX.test(segment)
    || GIT_MUTATION_REGEX.test(segment)
    || SCRIPT_WRITE_REGEX.test(segment);
}

function segmentMentionsProtected(segment) {
  const norm = segment.replaceAll("\\", "/").toLowerCase();
  const patterns = [
    /(?:^|[\s"'/<>=(])agents\.md(?:$|[\s"'<>)=])/,
    /(?:^|[\s"'/<>=(])docs\/constitution(?:\/|$|[\s"'<>)=])/,
    /(?:^|[\s"'/<>=(])\.agents\/hooks(?:\/|\.json|$|[\s"'<>)=])/,
    /(?:^|[\s"'/<>=(])\.githooks(?:\/|$|[\s"'<>)=])/,
    /(?:^|[\s"'/<>=(])tools\/(?:check-governance|quality-baseline\.json|lib|linters)/,
    /(?:^|[\s"'/<>=(])\.github\/(?:codeowners|workflows)/,
  ];
  return patterns.some((re) => re.test(norm));
}

function evaluateCommandTool(args, platform) {
  const commandLine = args.CommandLine ?? args.command ?? "";
  if (platform === "win32" && hasUnquotedBashLineContinuation(commandLine)) {
    return {
      decision: "deny",
      reason: "[CORE-07] Backslash line continuation is forbidden in Windows pwsh.",
    };
  }
  const stripped = commandLine.replace(SAFE_FLAG_REGEX, "$1");
  for (const rawSeg of stripped.split(/(?:&&|\|\||[;|\r\n]+)/)) {
    const segment = rawSeg.trim();
    if (segment.length === 0) {
      continue;
    }
    if (isGitPushSegment(segment)) {
      return {
        decision: "deny",
        reason: "[CORE-08] Direct git push commands are blocked by carafe guard.",
      };
    }
    if (segmentMayWrite(segment) && segment.replaceAll("\\", "/").toLowerCase().includes(PERSONAL_GAMES_DIR)) {
      return {
        decision: "deny",
        reason: "[CAR-09] Modifying the owner's personal games directory is forbidden.",
      };
    }
    if (!isUnlocked() && segmentMayWrite(segment) && segmentMentionsProtected(segment)) {
      return {
        decision: "deny",
        reason: "[CORE-08] Shell command attempts to modify a protected governance path.",
      };
    }
  }
  return {};
}

export function evaluatePreToolUse(payload, repoRoot, options = {}) {
  const toolName = payload?.toolCall?.name ?? "";
  const args = payload?.toolCall?.args ?? {};
  if (toolName === "write_file" || toolName === "edit_file") {
    return evaluateWriteTool(args, repoRoot);
  }
  if (toolName === "run_command") {
    return evaluateCommandTool(args, options.platform ?? process.platform);
  }
  return {};
}

export function evaluatePreInvocation(payload) {
  const artifactDir = payload?.artifactDirectoryPath ?? "";
  const conversationId = payload?.conversationId ?? "";
  const step = payload?.initialNumSteps;
  if (!artifactDir || !conversationId || typeof step !== "number" || !Number.isFinite(step)) {
    return {};
  }
  const statePath = path.join(artifactDir, STATE_RELATIVE_PATH);
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(statePath, "utf8")) ?? {};
  } catch {
    state = {};
  }
  const lastStep = typeof state[conversationId]?.lastStep === "number" ? state[conversationId].lastStep : null;
  const shouldInject = step >= PRE_INVOCATION_STEP_INTERVAL
    && (lastStep === null || step - lastStep >= PRE_INVOCATION_STEP_INTERVAL || step < lastStep);
  if (!shouldInject) {
    return {};
  }
  state[conversationId] = { lastStep: step };
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  } catch {
    return {};
  }
  return {
    injectSteps: [{ systemMessage: { systemMessage: MICRO_ANCHOR_TEXT } }],
    terminationBehavior: "",
  };
}

function runNodeChecker(repoRoot, args) {
  try {
    execFileSync("node", args, {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: CHECK_TIMEOUT_MS,
    });
    return { ok: true, output: "" };
  } catch (error) {
    const out = `${error?.stdout ?? ""}\n${error?.stderr ?? ""}`.trim();
    return { ok: false, output: out.slice(0, MAX_CHECK_OUTPUT_CHARS) };
  }
}

export function evaluateStop(payload, repoRoot) {
  if (payload?.continuationActive === true) {
    return {};
  }
  const checkerPath = path.join(repoRoot, "tools", "check-governance.mjs");
  if (!fs.existsSync(checkerPath)) {
    return {};
  }
  const result = runNodeChecker(repoRoot, ["tools/check-governance.mjs", "--working-tree"]);
  if (!result.ok) {
    return {
      decision: "continue",
      reason: `[CHECK-FAIL] Fix failing governance checks before finishing:\n${result.output}`,
    };
  }
  return {};
}

function resolveRepoRoot(payload) {
  const candidate = payload?.cwd
    ?? (Array.isArray(payload?.workspacePaths) ? payload.workspacePaths[0] : null)
    ?? process.cwd();
  try {
    return runGit(candidate, ["rev-parse", "--show-toplevel"]);
  } catch {
    return path.resolve(candidate);
  }
}

function main() {
  const rawInput = fs.readFileSync(0, "utf8").trim();
  if (rawInput.length === 0) {
    process.stdout.write("{}\n");
    return;
  }
  const payload = JSON.parse(rawInput);
  const repoRoot = resolveRepoRoot(payload);
  let output = {};
  if (payload?.hookEventName === "PreToolUse") {
    output = evaluatePreToolUse(payload, repoRoot);
  } else if (payload?.hookEventName === "PreInvocation") {
    output = evaluatePreInvocation(payload);
  } else if (payload?.hookEventName === "Stop") {
    output = evaluateStop(payload, repoRoot);
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  try {
    main();
  } catch {
    process.stdout.write("{}\n");
  }
}
