import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isEligibleBranchName, selectBranches } from "../scripts/ci/select-branches.mjs";
import { combineBranches } from "../scripts/ci/combine-branches.mjs";
import { scanWorkflows } from "../scripts/ci/check-no-auto-merge.mjs";
import {
  assertOutboundActionsAllowedInEnv,
  getAppEnvironment,
  isPreviewEnvironment,
} from "@/lib/security/environment";

function git(args: string[], cwd: string) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
}

const tempDirs: string[] = [];

function createTempRepoWithRemote() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cd-preview-test-"));
  tempDirs.push(root);
  const remoteDir = path.join(root, "origin.git");
  const workDir = path.join(root, "work");
  fs.mkdirSync(remoteDir);
  fs.mkdirSync(workDir);

  git(["init", "--bare", "--initial-branch=main"], remoteDir);
  git(["init", "--initial-branch=main"], workDir);
  git(["config", "user.name", "Test Bot"], workDir);
  git(["config", "user.email", "test@example.com"], workDir);
  git(["remote", "add", "origin", remoteDir], workDir);

  fs.writeFileSync(path.join(workDir, "app.txt"), "base line\n", "utf8");
  git(["add", "."], workDir);
  git(["commit", "-m", "initial"], workDir);
  git(["push", "-u", "origin", "main"], workDir);

  return { remoteDir, workDir };
}

function makeBranch(workDir: string, branch: string, file: string, content: string) {
  git(["checkout", "-b", branch, "origin/main"], workDir);
  fs.writeFileSync(path.join(workDir, file), content, "utf8");
  git(["add", "."], workDir);
  git(["commit", "-m", `feat: update ${file}`], workDir);
  git(["push", "origin", branch], workDir);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Combined Branch Preview & Manual Release System", () => {
  it("correctly classifies eligible vs protected/excluded branch names", () => {
    expect(isEligibleBranchName("feature/payments")).toBe(true);
    expect(isEligibleBranchName("fix/login-bug")).toBe(true);
    expect(isEligibleBranchName("develop")).toBe(true);
    expect(isEligibleBranchName("main")).toBe(false);
    expect(isEligibleBranchName("master")).toBe(false);
    expect(isEligibleBranchName("preview-all")).toBe(false);
    expect(isEligibleBranchName("release/rc-20261231-abc1234")).toBe(false);
    expect(isEligibleBranchName("dependabot/npm/next")).toBe(false);
    expect(isEligibleBranchName("chore/branch-preview-release-system")).toBe(false);
  });

  it("combines multiple eligible branches cleanly and supports include/exclude modes", () => {
    const { workDir } = createTempRepoWithRemote();
    makeBranch(workDir, "feature/alpha", "alpha.txt", "alpha\n");
    makeBranch(workDir, "feature/beta", "beta.txt", "beta\n");
    makeBranch(workDir, "fix/gamma", "gamma.txt", "gamma\n");
    git(["fetch", "origin"], workDir);

    // 1. All mode
    const allManifest = selectBranches({ cwd: workDir, mode: "all" });
    expect(allManifest.selected.map((b) => b.name)).toEqual([
      "feature/alpha",
      "feature/beta",
      "fix/gamma",
    ]);
    const allRes = combineBranches({ cwd: workDir, manifest: allManifest });
    expect(allRes.status).toBe("SUCCESS");
    expect(allRes.merged).toHaveLength(3);
    expect(fs.existsSync(path.join(workDir, "alpha.txt"))).toBe(true);
    expect(fs.existsSync(path.join(workDir, "beta.txt"))).toBe(true);
    expect(fs.existsSync(path.join(workDir, "gamma.txt"))).toBe(true);

    // 2. Selected mode
    const selManifest = selectBranches({
      cwd: workDir,
      mode: "selected",
      includeBranches: ["feature/beta"],
    });
    expect(selManifest.selected.map((b) => b.name)).toEqual(["feature/beta"]);

    // 3. Exclude mode
    const excManifest = selectBranches({
      cwd: workDir,
      mode: "all",
      excludeBranches: ["fix/gamma"],
    });
    expect(excManifest.selected.map((b) => b.name)).toEqual([
      "feature/alpha",
      "feature/beta",
    ]);
  }, 20000);

  it("detects already-integrated branches and avoids duplicate merges", () => {
    const { workDir } = createTempRepoWithRemote();
    git(["checkout", "-b", "feature/merged", "origin/main"], workDir);
    git(["push", "origin", "feature/merged"], workDir);
    git(["fetch", "origin"], workDir);

    const manifest = selectBranches({ cwd: workDir, mode: "all" });
    expect(manifest.selected).toHaveLength(0);
    expect(manifest.alreadyIntegrated.map((b) => b.name)).toContain("feature/merged");
  });

  it("stops on merge conflict, reports conflicting files, and aborts cleanly", () => {
    const { workDir } = createTempRepoWithRemote();
    makeBranch(workDir, "feature/one", "app.txt", "change from one\n");
    makeBranch(workDir, "feature/two", "app.txt", "change from two\n");
    git(["fetch", "origin"], workDir);

    const manifest = selectBranches({ cwd: workDir, mode: "all" });
    const res = combineBranches({ cwd: workDir, manifest });
    expect(res.status).toBe("CONFLICT_DETECTED");
    expect(res.candidateSha).toBeNull();
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]?.branch).toBe("feature/two");
    expect(res.conflicts[0]?.conflictingFiles).toContain("app.txt");

    // Ensure repo is not left in a broken merge state
    const statusOut = git(["status", "--porcelain"], workDir);
    expect(statusOut).toBe("");
  }, 20000);

  it("passes manual-production-merge guardrail across all repo workflows", () => {
    const check = scanWorkflows();
    expect(check.ok).toBe(true);
    expect(check.scanned).toBeGreaterThanOrEqual(3);
    expect(check.violations).toEqual([]);
  });

  it("blocks forbidden auto-merge patterns when detected in a workflow", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cd-wf-test-"));
    tempDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, "bad.yml"),
      "steps:\n  - run: gh pr merge --auto\n  - run: vercel --prod\n  - run: git push origin main\n",
      "utf8"
    );
    const check = scanWorkflows(dir);
    expect(check.ok).toBe(false);
    expect(check.violations.length).toBeGreaterThanOrEqual(3);
  });

  it("correctly detects preview environment and blocks outbound actions", () => {
    const orig = process.env.VERCEL_ENV;
    try {
      process.env.VERCEL_ENV = "preview";
      expect(getAppEnvironment()).toBe("preview");
      expect(isPreviewEnvironment()).toBe(true);
      expect(assertOutboundActionsAllowedInEnv().allowed).toBe(false);

      process.env.VERCEL_ENV = "production";
      expect(getAppEnvironment()).toBe("production");
      expect(isPreviewEnvironment()).toBe(false);
    } finally {
      if (orig === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = orig;
    }
  });
});
