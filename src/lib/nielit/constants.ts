import type {
  NielitApplicationStatus,
  NielitCourseType,
  NielitStudentListItem,
  NielitSummaryKpis,
} from "@/types/nielit";

export const NIELIT_COURSE_TYPES = ["CCC", "O Level"] as const;

export const NIELIT_APPLICATION_STATUSES = [
  "Not Filled",
  "Documents Pending",
  "Form Ready",
  "Submitted",
  "Accepted",
  "Correction Required",
  "Rejected",
] as const;

export const NIELIT_ADMIT_CARD_STATUSES = ["Pending", "Available", "Delivered"] as const;

export const NIELIT_RESULT_STATUSES = [
  "Pending",
  "Passed",
  "Failed",
  "Absent",
  "Reappear",
] as const;

export const NIELIT_CERTIFICATE_STATUSES = ["Pending", "Received", "Delivered"] as const;

export const NIELIT_APPLICATION_FEE_STATUSES = [
  "Pending",
  "Paid",
  "Exempt",
  "Refunded",
] as const;

export const NIELIT_EXAM_MONTHS: readonly string[] = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const FORM_PENDING_STATUSES: readonly NielitApplicationStatus[] = [
  "Not Filled",
  "Documents Pending",
  "Form Ready",
  "Correction Required",
];

export const FORM_SUBMITTED_STATUSES: readonly NielitApplicationStatus[] = [
  "Submitted",
  "Accepted",
];

export const MAX_NIELIT_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_NIELIT_ATTACHMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export interface CourseLike {
  id?: string | null | undefined;
  code?: string | null | undefined;
  name?: string | null | undefined;
  defaultCourseKey?: string | null | undefined;
}

/**
 * Classifies a CertiDesk course into a NIELIT course type ("CCC" or "O Level")
 * using existing course metadata without creating duplicate records.
 */
export function classifyNielitCourse(course: CourseLike): NielitCourseType | null {
  const defaultKey = (course.defaultCourseKey ?? "").trim().toLowerCase();
  const code = (course.code ?? "").trim().toUpperCase().replace(/\s+/g, "-");
  const name = (course.name ?? "").trim().toLowerCase();

  if (
    defaultKey === "ccc" ||
    code === "CCC" ||
    code.startsWith("CCC-") ||
    /\bccc\b/i.test(name) ||
    name.includes("course on computer concepts") ||
    name.includes("certificate in computer course")
  ) {
    return "CCC";
  }

  if (
    defaultKey === "o_level" ||
    defaultKey === "o-level" ||
    defaultKey === "olevel" ||
    code === "O-LEVEL" ||
    code === "OLEVEL" ||
    code === "O_LEVEL" ||
    code === "OL" ||
    code.startsWith("O-LEVEL-") ||
    code.startsWith("OL-") ||
    /\bo[\s-]*level\b/i.test(name)
  ) {
    return "O Level";
  }

  return null;
}

export function computeNielitSummaryKpis(
  rows: ReadonlyArray<
    Pick<NielitStudentListItem, "formStatus" | "admitCardStatus" | "resultStatus">
  >
): NielitSummaryKpis {
  let formPending = 0;
  let formSubmitted = 0;
  let admitCardPending = 0;
  let resultAwaited = 0;
  let passed = 0;

  for (const row of rows) {
    if (FORM_PENDING_STATUSES.includes(row.formStatus)) {
      formPending += 1;
    }
    if (FORM_SUBMITTED_STATUSES.includes(row.formStatus)) {
      formSubmitted += 1;
      if (row.admitCardStatus === "Pending") {
        admitCardPending += 1;
      }
    }
    if (
      row.resultStatus === "Pending" &&
      (FORM_SUBMITTED_STATUSES.includes(row.formStatus) ||
        row.admitCardStatus !== "Pending")
    ) {
      resultAwaited += 1;
    }
    if (row.resultStatus === "Passed") {
      passed += 1;
    }
  }

  return {
    totalStudents: rows.length,
    formPending,
    formSubmitted,
    admitCardPending,
    resultAwaited,
    passed,
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) for exported string values.
 */
export function sanitizeSpreadsheetCell(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function formatExamMonthYear(
  examMonth: string | null | undefined,
  examYear: number | null | undefined
): string {
  if (examMonth && examYear) return `${examMonth} ${examYear}`;
  if (examMonth) return examMonth;
  if (examYear) return String(examYear);
  return "—";
}
