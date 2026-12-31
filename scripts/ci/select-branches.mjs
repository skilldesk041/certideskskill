#!/usr/bin/env node
/**
 * Deterministically selects eligible development branches for combined preview integration.
 * Never selects production (main/master), preview-all, release/*, or automation branches.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PROTECTED_EXACT = new Set(["main", "master", "preview-all", "HEAD", "gh-pages"]);

const EXCLUDED_PREFIXES = [
  "release/",
  "dependabot/",
  "renovate/",
  "snyk-",
  "automation/",
  "chore/branch-preview-release-system",
];

const ELIGIBLE_PREFIXES = [
  "feature/",
  "feat/",
  "fix/",
  "bugfix/",
  "hotfix/",
  "chore/",
  "refactor/",
  "docs/",
  "perf/",
];

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function parseList(raw) {
  if (!raw) return [];
  return raw
    .split(/[,\s]+/)
    .map((s) => s.trim().replace(/^origin\//, ""))
    .filter(Boolean);
}

export function isEligibleBranchName(name) {
  if (!name || PROTECTED_EXACT.has(name)) return false;
  if (EXCLUDED_PREFIXES.some((prefix) => name.startsWith(prefix))) return false;
  if (name === "develop") return true;
  return ELIGIBLE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export function discoverRemoteBranches(cwd, remote = "origin") {
  const out = git(
    ["for-each-ref", "--format=%(refname:short) %(objectname)", `refs/remotes/${remote}`],
    cwd
  );
  const branches = [];
  for (const line of out.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [fullRef, sha] = trimmed.split(/\s+/);
    if (!fullRef || !sha) continue;
    const shortName = fullRef.replace(new RegExp(`^${remote}/`), "");
    if (shortName === "HEAD") continue;
    branches.push({ name: shortName, ref: fullRef, sha });
  }
  return branches.sort((a, b) => a.name.localeCompare(b.name));
}

export function selectBranches({
  cwd = process.cwd(),
  remote = "origin",
  baseBranch = "main",
  mode = "all",
  includeBranches = [],
  excludeBranches = [],
  labelBranches = [],
}) {
  const baseRef = `${remote}/${baseBranch}`;
  const baseSha = git(["rev-parse", baseRef], cwd);
  const allRemote = discoverRemoteBranches(cwd, remote);
  const includeSet = new Set(includeBranches.map((b) => b.replace(/^origin\//, "")));
  const excludeSet = new Set(excludeBranches.map((b) => b.replace(/^origin\//, "")));
  const labelSet = new Set(labelBranches.map((b) => b.replace(/^origin\//, "")));

  const selected = [];
  const excluded = [];
  const alreadyIntegrated = [];

  for (const branch of allRemote) {
    if (branch.name === baseBranch) continue;

    if (!isEligibleBranchName(branch.name)) {
      excluded.push({
        name: branch.name,
        sha: branch.sha,
        reason: "protected_or_ineligible",
      });
      continue;
    }

    if (excludeSet.has(branch.name)) {
      excluded.push({
        name: branch.name,
        sha: branch.sha,
        reason: "explicitly_excluded",
      });
      continue;
    }

    if (mode === "selected" && !includeSet.has(branch.name)) {
      excluded.push({
        name: branch.name,
        sha: branch.sha,
        reason: "not_in_selected_list",
      });
      continue;
    }

    if (mode === "preview-ready-label" && !labelSet.has(branch.name)) {
      excluded.push({
        name: branch.name,
        sha: branch.sha,
        reason: "missing_preview_ready_label",
      });
      continue;
    }

    // Detect already-integrated commits (branch tip is already an ancestor of base)
    let isAncestor = false;
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", branch.sha, baseSha], {
        cwd,
        stdio: "ignore",
      });
      isAncestor = true;
    } catch {
      isAncestor = false;
    }

    if (isAncestor) {
      alreadyIntegrated.push({
        name: branch.name,
        sha: branch.sha,
        reason: "already_in_base",
      });
      continue;
    }

    selected.push(branch);
  }

  return {
    baseBranch,
    baseRef,
    baseSha,
    mode,
    selected,
    excluded,
    alreadyIntegrated,
    generatedAt: new Date().toISOString(),
  };
}

async function fetchPreviewReadyLabelBranches() {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  if (!repo || !token) {
    throw new Error(
      "GITHUB_REPOSITORY and GITHUB_TOKEN are required for preview-ready-label mode."
    );
  }
  const url = `https://api.github.com/repos/${repo}/pulls?state=open&per_page=100`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub PR API returned HTTP ${res.status}`);
  }
  const pulls = await res.json();
  return pulls
    .filter(
      (pr) =>
        pr.head?.repo?.full_name === repo &&
        Array.isArray(pr.labels) &&
        pr.labels.some((lbl) => lbl.name === "preview-ready")
    )
    .map((pr) => pr.head.ref);
}

// CLI execution
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const mode = (process.env.PREVIEW_MODE || "all").trim();
  const baseBranch = (process.env.BASE_BRANCH || "main").trim();
  const includeBranches = parseList(process.env.INCLUDE_BRANCHES || "");
  const excludeBranches = parseList(process.env.EXCLUDE_BRANCHES || "");
  const outFile = process.env.MANIFEST_PATH || "integration-manifest.json";

  (async () => {
    const labelBranches =
      mode === "preview-ready-label" ? await fetchPreviewReadyLabelBranches() : [];
    const manifest = selectBranches({
      mode,
      baseBranch,
      includeBranches,
      excludeBranches,
      labelBranches,
    });
    fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2), "utf8");
    console.log(
      `Selected ${manifest.selected.length} branch(es), skipped ${manifest.alreadyIntegrated.length} already-integrated, excluded ${manifest.excluded.length}.`
    );
  })().catch((err) => {
    console.error(`select-branches failed: ${err.message}`);
    process.exit(1);
  });
}
