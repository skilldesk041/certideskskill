#!/usr/bin/env node
/**
 * Bounded polling verification for standard Vercel Preview Deployments via GitHub Deployments API.
 * NEVER fabricates deployment URLs. Returns explicit status if unverified or timed out.
 */
import fs from "node:fs";

const repo = process.env.GITHUB_REPOSITORY;
const token = process.env.GITHUB_TOKEN;
const commitSha = process.env.DEPLOY_SHA;
const maxWaitMs = Number(process.env.VERCEL_WAIT_TIMEOUT_MS || "180000"); // 3 min bounded
const intervalMs = 10000;
const outFile = process.env.DEPLOY_STATUS_PATH || "vercel-deployment.json";

async function ghFetch(url) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status} for ${url}`);
  return res.json();
}

async function main() {
  if (!repo || !token || !commitSha) {
    const result = {
      status: "SKIPPED",
      url: null,
      reason: "GITHUB_REPOSITORY, GITHUB_TOKEN, or DEPLOY_SHA missing.",
    };
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2), "utf8");
    console.log(result.reason);
    return;
  }

  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const deployments = await ghFetch(
      `https://api.github.com/repos/${repo}/deployments?sha=${encodeURIComponent(commitSha)}&per_page=10`
    );
    const previewDeploy = deployments.find((d) => {
      const env = String(d.environment || "").toLowerCase();
      return env.includes("preview") && !env.includes("production");
    });

    if (previewDeploy) {
      const statuses = await ghFetch(
        `https://api.github.com/repos/${repo}/deployments/${previewDeploy.id}/statuses?per_page=5`
      );
      const latest = statuses[0];
      if (latest) {
        if (latest.state === "success") {
          const url = latest.environment_url || latest.target_url || null;
          const result = {
            status: url ? "PREVIEW READY" : "VERIFIED_NO_URL",
            url,
            environment: previewDeploy.environment,
            deploymentId: previewDeploy.id,
            sha: commitSha,
          };
          fs.writeFileSync(outFile, JSON.stringify(result, null, 2), "utf8");
          console.log(`Vercel preview verified: ${url || "(no URL returned)"}`);
          return;
        }
        if (latest.state === "failure" || latest.state === "error") {
          const result = {
            status: "FAILED",
            url: latest.environment_url || latest.target_url || null,
            reason:
              latest.description || `Deployment ended with state '${latest.state}'.`,
            sha: commitSha,
          };
          fs.writeFileSync(outFile, JSON.stringify(result, null, 2), "utf8");
          console.error(result.reason);
          process.exit(1);
        }
      }
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  const timedOut = {
    status: "UNVERIFIED_TIMEOUT",
    url: null,
    reason: `No completed Vercel preview deployment found within ${Math.round(maxWaitMs / 1000)}s.`,
    sha: commitSha,
  };
  fs.writeFileSync(outFile, JSON.stringify(timedOut, null, 2), "utf8");
  console.warn(timedOut.reason);
}

main().catch((err) => {
  console.error(`verify-vercel-preview failed: ${err.message}`);
  process.exit(1);
});
