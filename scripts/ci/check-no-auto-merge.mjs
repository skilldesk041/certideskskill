#!/usr/bin/env node
/**
 * Static guardrail verifying that NO GitHub Actions workflow can auto-merge into main
 * or run automated production deployments (vercel --prod / push to main / gh pr merge).
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const FORBIDDEN_PATTERNS = [
  { name: "gh pr merge", regex: /\bgh\s+pr\s+merge\b/i },
  { name: "auto-merge enablement", regex: /enablePullRequestAutoMerge|--auto\b/i },
  { name: "vercel --prod", regex: /\bvercel\b[^\n]*--prod\b/i },
  {
    name: "direct push to main",
    regex:
      /\bgit\s+push\b[^\n]*\b(origin\s+main|origin\s+master|HEAD:main|HEAD:master|refs\/heads\/main)\b/i,
  },
  { name: "merge queue mutation", regex: /\benqueuePullRequest\b/i },
];

export function scanWorkflows(
  workflowsDir = path.join(process.cwd(), ".github", "workflows")
) {
  if (!fs.existsSync(workflowsDir)) return { ok: true, scanned: 0, violations: [] };
  const files = fs.readdirSync(workflowsDir).filter((f) => /\.ya?ml$/i.test(f));
  const violations = [];

  for (const file of files) {
    const content = fs.readFileSync(path.join(workflowsDir, file), "utf8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      // Ignore YAML comment lines explaining the policy
      if (line.trim().startsWith("#")) return;
      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.regex.test(line)) {
          violations.push({ file, line: idx + 1, rule: rule.name, text: line.trim() });
        }
      }
    });
  }

  return { ok: violations.length === 0, scanned: files.length, violations };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const result = scanWorkflows();
  if (!result.ok) {
    console.error("FORBIDDEN auto-merge or production deploy pattern detected:");
    for (const v of result.violations) {
      console.error(`  - ${v.file}:${v.line} [${v.rule}]: ${v.text}`);
    }
    process.exit(1);
  }
  console.log(
    `Manual production merge guardrail passed (${result.scanned} workflow file(s) scanned).`
  );
}
