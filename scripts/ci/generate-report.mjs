#!/usr/bin/env node
/**
 * Generates a structured Markdown integration summary for GitHub Actions $GITHUB_STEP_SUMMARY.
 * Never reports SUCCESS for unverified or incomplete operations.
 */
import fs from "node:fs";

function readJson(p) {
  try {
    return p && fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
  } catch {
    return null;
  }
}

const manifest = readJson(process.env.MANIFEST_PATH || "integration-manifest.json");
const result = readJson(process.env.RESULT_PATH || "integration-result.json");
const deploy = readJson(process.env.DEPLOY_STATUS_PATH || "vercel-deployment.json");
const summaryFile = process.env.GITHUB_STEP_SUMMARY;
const outFile = process.env.REPORT_PATH || "integration-report.md";

const runId = process.env.GITHUB_RUN_ID || "local";
const overallStatus =
  process.env.OVERALL_STATUS ||
  (result?.status === "CONFLICT_DETECTED"
    ? "CONFLICT DETECTED"
    : deploy?.status === "PREVIEW READY"
      ? "PREVIEW READY"
      : result?.status === "SUCCESS"
        ? "WAITING FOR MANUAL MERGE"
        : "FAILED");

const lines = [
  `# Combined Branch Preview Integration Report`,
  ``,
  `| Field | Value |`,
  `| --- | --- |`,
  `| **Overall Status** | \`${overallStatus}\` |`,
  `| **Run ID** | \`${runId}\` |`,
  `| **Base Branch / Commit** | \`${manifest?.baseBranch || "main"}\` @ \`${(manifest?.baseSha || "").slice(0, 7) || "unknown"}\` |`,
  `| **Integration Commit** | \`${(result?.candidateSha || "").slice(0, 7) || "none"}\` |`,
  `| **Unchanged From Preview** | \`${String(Boolean(result?.unchangedFromPreview))}\` |`,
  `| **Vercel Deployment Status** | \`${deploy?.status || "NOT_RUN"}\` |`,
  `| **Combined Preview URL** | ${deploy?.url ? deploy.url : "_Not verified / unavailable_"} |`,
  `| **Release Candidate Branch** | ${process.env.RC_BRANCH ? `\`${process.env.RC_BRANCH}\`` : "_None created_"} |`,
  `| **Release Pull Request** | ${process.env.RC_PR_URL ? process.env.RC_PR_URL : "_None created_"} |`,
  `| **Manual Merge Policy** | **WAITING FOR MANUAL MERGE — auto-merge disabled** |`,
  `| **Duration (merge step)** | ${result?.durationMs != null ? `${result.durationMs} ms` : "—"} |`,
  ``,
  `## Selected Branches (${manifest?.selected?.length || 0})`,
  ``,
];

if (manifest?.selected?.length) {
  for (const b of manifest.selected) {
    lines.push(`- \`${b.name}\` @ \`${b.sha.slice(0, 7)}\``);
  }
} else {
  lines.push(`_None selected._`);
}

if (manifest?.alreadyIntegrated?.length) {
  lines.push(
    ``,
    `## Already Integrated (Skipped Duplicates: ${manifest.alreadyIntegrated.length})`,
    ``
  );
  for (const b of manifest.alreadyIntegrated) {
    lines.push(`- \`${b.name}\` @ \`${b.sha.slice(0, 7)}\``);
  }
}

if (manifest?.excluded?.length) {
  lines.push(``, `## Excluded Branches (${manifest.excluded.length})`, ``);
  for (const b of manifest.excluded) {
    lines.push(`- \`${b.name}\` (${b.reason})`);
  }
}

if (result?.conflicts?.length) {
  lines.push(``, `## Conflicts Detected`, ``);
  for (const c of result.conflicts) {
    lines.push(`### Branch: \`${c.branch}\` @ \`${c.sha.slice(0, 7)}\``);
    lines.push(`Conflicting files:`);
    for (const f of c.conflictingFiles) {
      lines.push(`- \`${f}\``);
    }
    lines.push(
      ``,
      `> Previous successful \`preview-all\` was preserved. Resolve conflicts manually and rerun.`
    );
  }
}

lines.push(
  ``,
  `## Quality Gate Results`,
  ``,
  `- **No-Auto-Merge Guard:** \`${process.env.GUARD_STATUS || "NOT_RUN"}\``,
  `- **Env Validation:** \`${process.env.ENV_STATUS || "NOT_RUN"}\``,
  `- **Type-check:** \`${process.env.TYPECHECK_STATUS || "NOT_RUN"}\``,
  `- **Lint:** \`${process.env.LINT_STATUS || "NOT_RUN"}\``,
  `- **Format Check:** \`${process.env.FORMAT_STATUS || "NOT_RUN"}\``,
  `- **Unit Tests:** \`${process.env.TEST_STATUS || "NOT_RUN"}\``,
  `- **Dependency Audit:** \`${process.env.AUDIT_STATUS || "NOT_RUN"}\``,
  `- **Production Build:** \`${process.env.BUILD_STATUS || "NOT_RUN"}\``,
  ``
);

const markdown = lines.join("\n");
fs.writeFileSync(outFile, markdown, "utf8");
if (summaryFile) {
  fs.appendFileSync(summaryFile, `${markdown}\n`, "utf8");
}
console.log(`Integration report written to ${outFile}`);
