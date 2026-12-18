export function computeGradeAndResult(
  percentage: number,
  allSubjectsPassed: boolean
): { grade: string; result: "PASS" | "FAIL" } {
  if (!allSubjectsPassed || percentage < 35) {
    return { grade: "F", result: "FAIL" };
  }
  if (percentage >= 90) return { grade: "A+", result: "PASS" };
  if (percentage >= 80) return { grade: "A", result: "PASS" };
  if (percentage >= 70) return { grade: "B+", result: "PASS" };
  if (percentage >= 60) return { grade: "B", result: "PASS" };
  if (percentage >= 50) return { grade: "C", result: "PASS" };
  return { grade: "D", result: "PASS" };
}
