declare module "../scripts/ci/select-branches.mjs" {
  export interface SelectedBranch {
    name: string;
    ref: string;
    sha: string;
  }
  export interface SelectionManifest {
    baseBranch: string;
    baseRef: string;
    baseSha: string;
    mode: string;
    selected: SelectedBranch[];
    excluded: Array<{ name: string; sha: string; reason: string }>;
    alreadyIntegrated: Array<{ name: string; sha: string; reason: string }>;
    generatedAt: string;
  }
  export function isEligibleBranchName(name: string): boolean;
  export function selectBranches(options: {
    cwd?: string;
    remote?: string;
    baseBranch?: string;
    mode?: string;
    includeBranches?: string[];
    excludeBranches?: string[];
    labelBranches?: string[];
  }): SelectionManifest;
}

declare module "../scripts/ci/combine-branches.mjs" {
  import type { SelectionManifest } from "../scripts/ci/select-branches.mjs";
  export interface CombineResult {
    status: "SUCCESS" | "CONFLICT_DETECTED";
    baseSha: string;
    integrationBranch: string;
    candidateSha: string | null;
    candidateTree: string | null;
    merged: Array<{ name: string; sha: string }>;
    skippedDuplicates: Array<{ name: string; sha: string }>;
    conflicts: Array<{
      branch: string;
      sha: string;
      mergedBeforeConflict: string[];
      conflictingFiles: string[];
      message: string;
    }>;
    durationMs: number;
    unchangedFromPreview: boolean;
  }
  export function combineBranches(options: {
    cwd?: string;
    manifest: SelectionManifest;
    integrationBranch?: string;
    remote?: string;
  }): CombineResult;
}

declare module "../scripts/ci/check-no-auto-merge.mjs" {
  export function scanWorkflows(workflowsDir?: string): {
    ok: boolean;
    scanned: number;
    violations: Array<{ file: string; line: number; rule: string; text: string }>;
  };
}
