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
export function discoverRemoteBranches(cwd: string, remote?: string): SelectedBranch[];
export function selectBranches(options: {
  cwd?: string;
  remote?: string;
  baseBranch?: string;
  mode?: string;
  includeBranches?: string[];
  excludeBranches?: string[];
  labelBranches?: string[];
}): SelectionManifest;
