import fs from "node:fs";
import path from "node:path";
import { formatDiagnostic, normalizeRepoPath } from "./governance-paths.mjs";

const MARKDOWN_LINK_PATTERN = /\[[^\]]*\]\(([^)]+)\)/g;
const GOVERNANCE_DIRS = [
  "docs/constitution",
  ".agents/hooks",
  ".githooks",
  "tools/lib",
  "tools/linters",
];
const GOVERNANCE_FILES = [
  "AGENTS.md",
  "app/AGENTS.md",
  ".agents/hooks.json",
  "tools/check-governance.mjs",
  "tools/check-governance.test.mjs",
  ".github/CODEOWNERS",
  ".github/workflows/governance-and-security.yml",
];

const SECRET_RULES = [
  {
    id: "nintendo-switch-key-material",
    pattern: /\b(master_key_[0-9a-f]{2}|header_key|titlekek_[0-9a-f]{2}|key_area_key_application_[0-9a-f]{2}|key_area_key_ocean_[0-9a-f]{2}|key_area_key_system_[0-9a-f]{2}|package1_key_[0-9a-f]{2}|package2_key_[0-9a-f]{2}|bis_key_[0-9a-f]{2}|sd_card_kek_source|header_kek_source)\s*=\s*[0-9a-f]{32,64}\b/i,
    reason: "Nintendo Switch console key material detected",
  },
  {
    id: "nintendo-switch-prod-keys-file",
    pattern: /\bprod\.keys\b.*=\s*[0-9a-f]{32,}/i,
    reason: "prod.keys assignment detected",
  },
  {
    id: "personal-windows-path-leak",
    pattern: /(c:[\\/]users[\\/]|d:[\\/]carafe(?:[\\/]|$))/i,
    reason: "Hardcoded personal Windows path detected",
  },
];

function collectDirFiles(repoRoot, relDir, out) {
  const fullDir = path.join(repoRoot, relDir);
  if (!fs.existsSync(fullDir)) {
    return;
  }
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const childRel = normalizeRepoPath(path.join(relDir, entry.name));
    if (entry.isDirectory()) {
      collectDirFiles(repoRoot, childRel, out);
    } else if (entry.isFile()) {
      out.push(childRel);
    }
  }
}

export function listGovernanceFiles(repoRoot) {
  const out = [];
  for (const rel of GOVERNANCE_FILES) {
    if (fs.existsSync(path.join(repoRoot, rel))) {
      out.push(rel);
    }
  }
  for (const relDir of GOVERNANCE_DIRS) {
    collectDirFiles(repoRoot, relDir, out);
  }
  return [...new Set(out)].sort();
}

export function validateGovernanceLineEndings(repoRoot) {
  const errors = [];
  for (const rel of listGovernanceFiles(repoRoot)) {
    const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    if (content.includes("\r")) {
      errors.push(formatDiagnostic(rel, 1, "CORE-07", "CR/CRLF line ending detected", "Convert file to LF"));
    }
    if (content.length > 0 && !content.endsWith("\n")) {
      errors.push(formatDiagnostic(rel, 1, "CORE-07", "Missing trailing LF newline", "Append trailing LF"));
    }
  }
  return errors;
}

function collectMarkdownFiles(repoRoot) {
  const files = [];
  for (const rel of ["AGENTS.md", "app/AGENTS.md"]) {
    if (fs.existsSync(path.join(repoRoot, rel))) {
      files.push(rel);
    }
  }
  const constDir = path.join(repoRoot, "docs", "constitution");
  if (fs.existsSync(constDir)) {
    for (const entry of fs.readdirSync(constDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".md")) {
        files.push(normalizeRepoPath(path.join("docs", "constitution", entry.name)));
      }
    }
  }
  return files;
}

function isExternalLink(rawTarget) {
  return rawTarget.startsWith("#")
    || rawTarget.startsWith("http://")
    || rawTarget.startsWith("https://")
    || rawTarget.startsWith("mailto:");
}

function checkMarkdownLineLinks(line, lineNumber, rel, baseDir, errors) {
  MARKDOWN_LINK_PATTERN.lastIndex = 0;
  let match = MARKDOWN_LINK_PATTERN.exec(line);
  while (match !== null) {
    const raw = match[1].trim();
    const targetPath = raw.split("#")[0].split("?")[0];
    if (!isExternalLink(raw) && targetPath.length > 0 && !fs.existsSync(path.resolve(baseDir, targetPath))) {
      errors.push(formatDiagnostic(rel, lineNumber, "CORE-07", `Broken relative link '${raw}'`, "Fix target path"));
    }
    match = MARKDOWN_LINK_PATTERN.exec(line);
  }
}

function checkMarkdownFileLinks(repoRoot, rel, errors) {
  const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
  const baseDir = path.dirname(path.join(repoRoot, rel));
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    checkMarkdownLineLinks(lines[i], i + 1, rel, baseDir, errors);
  }
}

export function validateMarkdownLinks(repoRoot) {
  const errors = [];
  for (const rel of collectMarkdownFiles(repoRoot)) {
    checkMarkdownFileLinks(repoRoot, rel, errors);
  }
  return errors;
}

function isSecretScanExempt(rel) {
  const norm = normalizeRepoPath(rel);
  return norm === "tools/linters/gitleaks.toml"
    || norm === "tools/lib/governance-content.mjs"
    || norm === "tools/check-governance.test.mjs"
    || norm === ".agents/hooks/carafe-guard.mjs"
    || norm === ".agents/hooks/carafe-guard.test.mjs"
    || norm === "docs/constitution/01-carafe.md"
    || norm === "AGENTS.md";
}

function scanTextForSecrets(rel, content, errors) {
  if (isSecretScanExempt(rel)) {
    return;
  }
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const rule of SECRET_RULES) {
      if (rule.pattern.test(lines[i])) {
        errors.push(formatDiagnostic(rel, i + 1, "CORE-07", `${rule.reason} (${rule.id})`, "Remove secret or personal path"));
      }
    }
  }
}

export function validateSecretsInFiles(repoRoot, relativeFiles) {
  const errors = [];
  for (const rel of relativeFiles) {
    const fullPath = path.join(repoRoot, rel);
    if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      continue;
    }
    const buffer = fs.readFileSync(fullPath);
    if (buffer.includes(0)) {
      continue;
    }
    scanTextForSecrets(rel, buffer.toString("utf8"), errors);
  }
  return errors;
}
