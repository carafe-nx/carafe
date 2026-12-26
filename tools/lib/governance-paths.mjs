import path from "node:path";

const PROTECTED_EXACT = new Set([
  "agents.md",
  ".agents/hooks.json",
  "tools/quality-baseline.json",
  ".github/codeowners",
]);

const PROTECTED_PREFIXES = [
  "docs/constitution/",
  ".agents/hooks/",
  ".githooks/",
  "tools/lib/",
  "tools/linters/",
  ".github/workflows/",
  "tools/check-governance.",
];

export function formatDiagnostic(file, line, ruleId, reason, fix) {
  const norm = String(file).replaceAll("\\", "/");
  return `${norm}:${line}: [${ruleId}] ${reason} -> ${fix}`;
}

export function normalizeRepoPath(relativePath) {
  if (typeof relativePath !== "string" || relativePath.length === 0) {
    return "";
  }
  return path.posix
    .normalize(relativePath.replaceAll("\\", "/"))
    .replace(/^(?:\.\/)+/, "")
    .replace(/^\/+/, "");
}

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isQualityBaselinePath(relativePath) {
  return normalizeRepoPath(relativePath).toLowerCase() === "tools/quality-baseline.json";
}

export function isProtectedGovernancePath(relativePath) {
  const norm = normalizeRepoPath(relativePath).toLowerCase();
  if (norm.length === 0) {
    return false;
  }
  if (PROTECTED_EXACT.has(norm) || norm.endsWith("/agents.md")) {
    return true;
  }
  return PROTECTED_PREFIXES.some((prefix) => norm === prefix.slice(0, -1) || norm.startsWith(prefix));
}

function validateBaselineShape(label, data, errors) {
  if (!isPlainObject(data)) {
    errors.push(`${label} baseline must be a plain object`);
    return false;
  }
  if (data.schema_version !== 1) {
    errors.push(`${label} baseline schema_version must be 1`);
    return false;
  }
  if (!isPlainObject(data.limits)) {
    errors.push(`${label} baseline limits must be a plain object`);
    return false;
  }
  if (!isPlainObject(data.files)) {
    errors.push(`${label} baseline files must be a plain object`);
    return false;
  }
  return true;
}

function compareLimitsMonotonic(prevLimits, nextLimits, errors) {
  for (const [key, prevVal] of Object.entries(prevLimits)) {
    if (!Object.hasOwn(nextLimits, key)) {
      errors.push(`limits.${key} was removed`);
      continue;
    }
    const nextVal = nextLimits[key];
    if (typeof nextVal !== "number" || !Number.isFinite(nextVal) || nextVal < 0) {
      errors.push(`limits.${key} must be a finite number >= 0`);
      continue;
    }
    if (typeof prevVal === "number" && Number.isFinite(prevVal) && nextVal > prevVal) {
      errors.push(`limits.${key} increased from ${prevVal} to ${nextVal}`);
    }
  }
}

function compareFileMetrics(file, prevMetrics, nextMetrics, errors) {
  if (!isPlainObject(nextMetrics) || !isPlainObject(prevMetrics)) {
    errors.push(`files.${file} metrics must be a plain object`);
    return;
  }
  for (const [metric, nextVal] of Object.entries(nextMetrics)) {
    if (!Object.hasOwn(prevMetrics, metric)) {
      errors.push(`files.${file}.${metric} is a new baseline metric`);
      continue;
    }
    const prevVal = prevMetrics[metric];
    if (typeof nextVal !== "number" || !Number.isFinite(nextVal) || nextVal < 0) {
      errors.push(`files.${file}.${metric} must be a finite number >= 0`);
      continue;
    }
    if (typeof prevVal === "number" && Number.isFinite(prevVal) && nextVal > prevVal) {
      errors.push(`files.${file}.${metric} increased from ${prevVal} to ${nextVal}`);
    }
  }
}

export function compareBaselineMonotonic(prev, next) {
  const errors = [];
  const prevOk = validateBaselineShape("previous", prev, errors);
  const nextOk = validateBaselineShape("next", next, errors);
  if (!prevOk || !nextOk) {
    return { ok: false, errors };
  }
  compareLimitsMonotonic(prev.limits, next.limits, errors);
  for (const [file, nextMetrics] of Object.entries(next.files)) {
    if (!Object.hasOwn(prev.files, file)) {
      errors.push(`files.${file} is a new baseline entry`);
      continue;
    }
    compareFileMetrics(file, prev.files[file], nextMetrics, errors);
  }
  return { ok: errors.length === 0, errors };
}
