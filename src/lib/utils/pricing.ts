/**
 * Single authoritative calculation for student admission wallet charge.
 * Used identically by both AdmitStudentForm (UI/confirmation modal) and
 * student.service.ts (server-side atomic wallet deduction).
 */
export function resolveAuthoritativeAdmissionChargePaise(
  instituteAdmissionFeePaise: number,
  course?: {
    defaultCourseKey?: string | undefined;
    admissionFeePaise?: number | undefined;
  } | null
): number {
  if (course?.defaultCourseKey && typeof course.admissionFeePaise === "number") {
    return Math.max(0, Math.round(course.admissionFeePaise));
  }
  return Math.max(0, Math.round(instituteAdmissionFeePaise));
}
