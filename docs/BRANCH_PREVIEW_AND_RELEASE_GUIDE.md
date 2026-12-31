# Combined Branch Preview & Manual Production Release Guide

This system lets you test multiple development branches together on a **single zero-additional-cost Vercel Preview deployment** while keeping **production merging strictly manual**.

> **Core Policy:**
> **Automatic Integration → Automatic Testing → Automatic Preview Deployment → Manual Production Merge → Automatic Production Deployment.**

---

## 1. Branch Architecture (Zero Extra Cost)

| Branch                          | Purpose                                                          | Auto-updated by CI?              |
| ------------------------------- | ---------------------------------------------------------------- | -------------------------------- |
| `main`                          | Production branch (deployed by Vercel after **manual** PR merge) | **Never**                        |
| `preview-all`                   | Combined preview branch for testing multiple branches together   | Yes (only after all checks pass) |
| `feature/*`, `fix/*`, `develop` | Development branches                                             | **Never modified or deleted**    |
| `release/rc-*`                  | Immutable, tested release candidates frozen for PR review        | **Never overwritten**            |

---

## 2. Included Workflows & Scripts

- `.github/workflows/combined-preview.yml` — Manual workflow (`workflow_dispatch`) to combine eligible branches, run all mandatory quality gates, update `preview-all`, verify the real Vercel Preview Deployment URL, and optionally create a release candidate PR.
- `.github/workflows/release-candidate.yml` — Manual workflow to freeze the current verified `preview-all` commit into a new immutable `release/rc-*` branch and open a PR to `main`.
- `.github/workflows/ci.yml` — Read-only CI check (`check-no-auto-merge`, `validate-env`, `type-check`, `lint`, `format:check`, `test`, `build`).
- `scripts/ci/select-branches.mjs` — Deterministic branch discovery (`all`, `selected`, `preview-ready-label`) with exclude support & duplicate (`merge-base --is-ancestor`) detection.
- `scripts/ci/combine-branches.mjs` — Strict `--no-ff` merger that stops immediately on conflicts, aborts cleanly, and preserves the previous `preview-all`.
- `scripts/ci/verify-vercel-preview.mjs` — Bounded GitHub Deployments API poller retrieving the actual Vercel preview URL (never fabricates URLs).
- `scripts/ci/generate-report.mjs` — Writes complete Markdown summary to `$GITHUB_STEP_SUMMARY` and uploads JSON/MD artifacts.
- `scripts/ci/validate-env.mjs` — Prevents live Razorpay keys or enabled outbound calling in Preview.
- `scripts/ci/check-no-auto-merge.mjs` — Blocks `gh pr merge`, `--auto`, `vercel --prod`, `enqueuePullRequest`, and direct pushes to `main`.
- `src/components/layout/preview-banner.tsx` — Visible amber `PREVIEW ENVIRONMENT` banner rendered automatically only when `VERCEL_ENV === "preview"`.

---

## 3. How to Generate a Combined Preview

1. Open **GitHub → Actions → Combined Branch Preview → Run workflow**.
2. Choose `mode`:
   - `all`: combines every eligible `feature/*`, `fix/*`, and `develop` branch not yet in `main`.
   - `selected`: enter comma-separated branch names in `include_branches` (e.g. `feature/ai-voice-automation, fix/login`).
   - `preview-ready-label`: includes open non-fork PRs labeled `preview-ready`.
3. Optionally list branches in `exclude_branches`.
4. Leave `create_release_candidate` unchecked while still testing (check it only when ready to open a manual PR to `main`).
5. Click **Run workflow**.
6. When it finishes, open the workflow **Summary** for:
   - Integrated branches & exact commit SHAs
   - Quality gate results
   - Verified Vercel Preview Deployment URL

---

## 4. Resolving Merge Conflicts

If a conflict occurs:

1. The workflow stops immediately with status `CONFLICT DETECTED`.
2. **The previous working `preview-all` is completely preserved.**
3. Open the workflow Summary to see the exact conflicting branch and files.
4. Resolve locally on the conflicting branch:
   ```bash
   git fetch origin
   git checkout <conflicting-branch>
   git merge origin/main
   # Resolve conflict markers manually, run npm test, commit, and push
   ```
5. Rerun **Combined Branch Preview**.

---

## 5. Creating a Release Candidate & Manual Production Merge

1. Run **Actions → Create Release Candidate PR → Run workflow** (or enable `create_release_candidate` in `combined-preview.yml`).
2. This creates a **new immutable** branch `release/rc-YYYYMMDD-<shortsha>` and opens a pull request into `main`.
3. Review the preview deployment URL, included commits, and CI checks on the PR.
4. **Only when you are satisfied**, click **Merge pull request** on GitHub yourself.
5. Vercel automatically deploys `main` to production after your manual merge.

---

## 6. Required Manual Dashboard Settings (One-Time)

### GitHub Repository Settings

- **Settings → General → Pull Requests:** Ensure **Allow auto-merge** is **unchecked**.
- **Settings → Branches → Branch protection rule for `main`:**
  - Require a pull request before merging
  - Require status checks to pass before merging (`Type-check, Lint, Format, Test & Build`)
  - Block force pushes & deletions
  - _(Free plan note: On private repositories under GitHub Free, branch protection rules may require GitHub Pro/Team. Use public repo OR enforce via repo policy + our `check-no-auto-merge.mjs` workflow guardrail.)_
- **Settings → Actions → General:** Set default `GITHUB_TOKEN` workflow permissions to **Read repository contents** (each workflow explicitly declares minimal permissions).

### Vercel Project Settings (Standard Free Hobby / Existing Plan)

- **Production Branch:** `main`
- **Preview Deployments:** Enabled (default — no paid Custom Environments needed!)
- **Environment Variables (Scope: `Preview` only):**
  - Use a separate test/staging Firebase project where possible
  - Use Razorpay test keys (`rzp_test_*`), **never** `rzp_live_*`
  - Set `VOICE_AI_OUTBOUND_CALLING_ENABLED=false`
  - Do **not** copy production secrets into Preview scope

---

## 7. Free Plan Limitations (Transparent Disclosure)

- **GitHub Free (private repos):** Advanced branch protection rulesets & required reviewers may be gated behind GitHub Pro/Team. Our `check-no-auto-merge.mjs` guardrail blocks automation from merging, while repository access control protects `main`.
- **Vercel Hobby/Free:** Single preview environment scope (`Preview`), no paid Custom Environments, standard per-branch preview URLs (`https://<project>-git-preview-all-<team>.vercel.app` is auto-generated by Vercel for `preview-all`). Commercial usage limits apply per Vercel's terms.
- **GitHub Actions Free Minutes:** Manual `workflow_dispatch` triggers and tree-equality skipping (`unchangedFromPreview`) minimize minute usage.

---

## 8. Rollback & Recovery

1. **Application Rollback (Manual PR):**
   - Identify last good production commit from `git log origin/main`.
   - Open a revert branch & PR (`git revert -m 1 <merge-sha>`), review checks, and **manually merge**.
2. **Instant Vercel Rollback (Dashboard):**
   - Open **Vercel → Deployments**, find the previous successful Production deployment, click **⋯ → Promote to Production**.
3. **Database Compatibility Note:**
   - Rolling back application code does not automatically revert Firestore schema/data changes. Keep migrations additive and backward-compatible.
