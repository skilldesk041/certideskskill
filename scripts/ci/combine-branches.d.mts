import type { SelectionManifest } from "./select-branches.mjs";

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
