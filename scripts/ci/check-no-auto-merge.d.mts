export function scanWorkflows(workflowsDir?: string): {
  ok: boolean;
  scanned: number;
  violations: Array<{ file: string; line: number; rule: string; text: string }>;
};
