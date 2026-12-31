#!/usr/bin/env node
/**
 * Combines selected branches into a temporary integration branch created from baseSha.
 * NEVER uses unsafe auto-conflict resolution (-X ours / -X theirs).
 * NEVER modifies original feature branches or main.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

export function combineBranches({
  cwd = process.cwd(),
  manifest,
  integrationBranch = "tmp/integration-candidate",
  remote = "origin",
}) {
  const startTime = Date.now();
  const merged = [];
  const skippedDuplicates = [];
  const conflicts = [];

  // Ensure clean starting point from baseSha on a temporary branch
  git(["checkout", "-B", integrationBranch, manifest.baseSha], cwd);

  for (const branch of manifest.selected) {
    // Check if branch is already an ancestor of current integration candidate
    let alreadyInCandidate = false;
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", branch.sha, "HEAD"], {
        cwd,
        stdio: "ignore",
      });
      alreadyInCandidate = true;
    } catch {
      alreadyInCandidate = false;
    }

    if (alreadyInCandidate) {
      skippedDuplicates.push({ name: branch.name, sha: branch.sha });
      continue;
    }

    try {
      execFileSync(
        "git",
        [
          "merge",
          "--no-ff",
          "--no-edit",
          "-m",
          `chore(preview): integrate ${branch.name} (${branch.sha.slice(0, 7)})`,
          branch.sha,
        ],
        { cwd, stdio: "pipe", encoding: "utf8" }
      );
      merged.push({ name: branch.name, sha: branch.sha });
    } catch (err) {
      // Collect exact conflicting files safely, then abort merge cleanly
      let conflictingFiles = [];
      try {
        const diffOut = git(["diff", "--name-only", "--diff-filter=U"], cwd);
        conflictingFiles = diffOut
          .split("\n")
          .map((f) => f.trim())
          .filter(Boolean);
      } catch {
        conflictingFiles = [];
      }

      try {
        execFileSync("git", ["merge", "--abort"], { cwd, stdio: "ignore" });
      } catch {
        // Ignore if merge state was already cleaned
      }

      conflicts.push({
        branch: branch.name,
        sha: branch.sha,
        mergedBeforeConflict: merged.map((m) => m.name),
        conflictingFiles,
        message:
          conflictingFiles.length > 0
            ? `Merge conflict while integrating '${branch.name}' (${branch.sha.slice(0, 7)}).`
            : `Merge failed while integrating '${branch.name}': ${err.message}`,
      });

      // Stop immediately — do NOT skip conflicting branches or overwrite preview-all!
      return {
        status: "CONFLICT_DETECTED",
        baseSha: manifest.baseSha,
        integrationBranch,
        candidateSha: null,
        candidateTree: null,
        merged,
        skippedDuplicates,
        conflicts,
        durationMs: Date.now() - startTime,
        unchangedFromPreview: false,
      };
    }
  }

  const candidateSha = git(["rev-parse", "HEAD"], cwd);
  const candidateTree = git(["rev-parse", "HEAD^{tree}"], cwd);

  // Check if tree matches current preview-all to avoid redundant Vercel rebuilds
  let unchangedFromPreview = false;
  try {
    const previewTree = git(["rev-parse", `${remote}/preview-all^{tree}`], cwd);
    unchangedFromPreview = previewTree === candidateTree;
  } catch {
    unchangedFromPreview = false;
  }

  return {
    status: "SUCCESS",
    baseSha: manifest.baseSha,
    integrationBranch,
    candidateSha,
    candidateTree,
    merged,
    skippedDuplicates,
    conflicts: [],
    durationMs: Date.now() - startTime,
    unchangedFromPreview,
  };
}

// CLI execution
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const manifestPath = process.env.MANIFEST_PATH || "integration-manifest.json";
  const resultPath = process.env.RESULT_PATH || "integration-result.json";
  const integrationBranch = process.env.INTEGRATION_BRANCH || "tmp/integration-candidate";

  if (!fs.existsSync(manifestPath)) {
    console.error(`Manifest file not found: ${manifestPath}`);
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const result = combineBranches({ manifest, integrationBranch });
  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2), "utf8");

  if (result.status !== "SUCCESS") {
    const conflict = result.conflicts[0];
    console.error(
      `CONFLICT DETECTED on branch '${conflict.branch}' (${conflict.sha.slice(0, 7)})`
    );
    console.error(
      `Conflicting files:\n${conflict.conflictingFiles.map((f) => `  - ${f}`).join("\n")}`
    );
    console.error(
      `\nResolution guide:\n  1. git fetch origin\n  2. git checkout ${conflict.branch}\n  3. git merge origin/${manifest.baseBranch}  (or rebase onto conflicting branch)\n  4. Resolve conflicts manually, run tests, and push ${conflict.branch}\n  5. Rerun the Combined Preview workflow.`
    );
    process.exit(2);
  }

  console.log(
    `Integrated ${result.merged.length} branch(es) into ${result.candidateSha.slice(0, 7)} (unchangedFromPreview=${result.unchangedFromPreview}).`
  );
}
