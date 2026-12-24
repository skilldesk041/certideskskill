import type { StudentStatus, StudentType } from "@/types/domain";
import type { CertificateRecord, StudentMarksheetRecord } from "@/types/academic";

export const LIFECYCLE_STATUSES = [
  "active",
  "on_leave",
  "dropped",
  "completed",
  "suspended",
  "inactive",
  "cancelled",
] as const;

export type LifecycleStudentStatus = (typeof LIFECYCLE_STATUSES)[number];

export interface StudentStatusMeta {
  value: StudentStatus;
  label: string;
  description: string;
  occupiesSeat: boolean;
  restrictsPortalByDefault: boolean;
  stopsFutureFeesByDefault: boolean;
  requiresReason: boolean;
}

export const STUDENT_STATUS_META: Record<StudentStatus, StudentStatusMeta> = {
  active: {
    value: "active",
    label: "Active",
    description: "Currently enrolled with full portal and batch access.",
    occupiesSeat: true,
    restrictsPortalByDefault: false,
    stopsFutureFeesByDefault: false,
    requiresReason: false,
  },
  on_leave: {
    value: "on_leave",
    label: "On Leave",
    description: "Temporarily away with expected return date and configurable fees.",
    occupiesSeat: true,
    restrictsPortalByDefault: false,
    stopsFutureFeesByDefault: true,
    requiresReason: true,
  },
  dropped: {
    value: "dropped",
    label: "Dropped",
    description: "Left course; removed from active batch lists, dues preserved.",
    occupiesSeat: false,
    restrictsPortalByDefault: true,
    stopsFutureFeesByDefault: true,
    requiresReason: true,
  },
  completed: {
    value: "completed",
    label: "Completed",
    description: "Finished course; eligible for authorized certificate check.",
    occupiesSeat: false,
    restrictsPortalByDefault: false,
    stopsFutureFeesByDefault: true,
    requiresReason: false,
  },
  suspended: {
    value: "suspended",
    label: "Suspended",
    description: "Temporarily restricted from classes and portal access.",
    occupiesSeat: true,
    restrictsPortalByDefault: true,
    stopsFutureFeesByDefault: true,
    requiresReason: true,
  },
  inactive: {
    value: "inactive",
    label: "Inactive",
    description: "Not currently participating; can be reactivated anytime.",
    occupiesSeat: false,
    restrictsPortalByDefault: true,
    stopsFutureFeesByDefault: true,
    requiresReason: true,
  },
  cancelled: {
    value: "cancelled",
    label: "Cancelled",
    description: "Admission cancelled; historical records remain preserved.",
    occupiesSeat: false,
    restrictsPortalByDefault: true,
    stopsFutureFeesByDefault: true,
    requiresReason: true,
  },
  disabled: {
    value: "disabled",
    label: "Disabled",
    description: "Portal access disabled by administrator.",
    occupiesSeat: false,
    restrictsPortalByDefault: true,
    stopsFutureFeesByDefault: true,
    requiresReason: true,
  },
  deleted: {
    value: "deleted",
    label: "Archived / Deleted",
    description: "Soft-archived record retained for compliance and audit.",
    occupiesSeat: false,
    restrictsPortalByDefault: true,
    stopsFutureFeesByDefault: true,
    requiresReason: true,
  },
};

export const STUDENT_TYPE_OPTIONS: Array<{
  value: StudentType;
  label: string;
  description: string;
}> = [
  {
    value: "regular",
    label: "Regular Student",
    description: "Standard in-person enrolled student attending scheduled batches.",
  },
  {
    value: "certificate_only",
    label: "Certificate Only",
    description:
      "One-time certificate fee with no batch or regular attendance requirement.",
  },
  {
    value: "private",
    label: "Private",
    description: "Self-paced / exam-only candidate independent of daily batches.",
  },
  {
    value: "online",
    label: "Online",
    description: "Remote learner accessing classes and exams digitally.",
  },
  {
    value: "hybrid",
    label: "Hybrid",
    description: "Combination of classroom and online participation.",
  },
];

const REACTIVATION_ELIGIBLE_STATUSES = new Set<StudentStatus>([
  "inactive",
  "dropped",
  "suspended",
  "on_leave",
  "cancelled",
  "disabled",
]);

export function isStudentEligibleForReactivation(status: StudentStatus): boolean {
  return REACTIVATION_ELIGIBLE_STATUSES.has(status);
}

export function validateStatusTransition(
  from: StudentStatus,
  to: StudentStatus
): { valid: boolean; message?: string } {
  if (from === "deleted") {
    return {
      valid: false,
      message: "Archived/deleted students must be restored before changing status.",
    };
  }
  if (to === "deleted") {
    return {
      valid: false,
      message: "Use the Archive action to archive a student record.",
    };
  }
  return { valid: true };
}

export function isStudentOccupyingSeat(
  status: string | undefined,
  seatRetained?: boolean
): boolean {
  const st = (status ?? "active").toLowerCase();
  if (st === "active") return true;
  if ((st === "suspended" || st === "on_leave") && seatRetained !== false) {
    return true;
  }
  return false;
}

/**
 * Fixes duplicate batch timing in profile headers where batchName may already
 * include the timing string (e.g. "Morning (09:00-10:00)" + "09:00-10:00").
 */
export function formatBatchLabel(
  batchName?: string | null,
  timing?: string | null
): string {
  const name = (batchName ?? "").trim();
  const time = (timing ?? "").trim();
  if (!name) return time;
  if (!time) return name;

  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[\s–—-]+/g, " ")
      .trim();
  if (norm(name).includes(norm(time))) {
    return name;
  }
  return `${name} · ${time}`;
}

export function isFollowUpOverdue(
  followUpDate: string | null | undefined,
  status?: string | null,
  nowDate = new Date()
): boolean {
  if (!followUpDate) return false;
  if ((status ?? "pending").toLowerCase() === "completed") return false;
  const todayIst = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(nowDate);
  return followUpDate.slice(0, 10) < todayIst;
}

export interface AcademicProgressSummary {
  hasReliableData: boolean;
  percentage: number | null;
  label: string;
  detail: string;
}

/**
 * Computes academic progress strictly from reliable academic completion records
 * (published marksheets, issued certificates, or completed status), separate from
 * elapsed calendar duration.
 */
export function computeAcademicProgress(
  status: StudentStatus,
  marksheets: Pick<
    StudentMarksheetRecord,
    "published" | "revoked" | "totalObtained" | "totalMax"
  >[],
  certificates: Pick<CertificateRecord, "status">[]
): AcademicProgressSummary {
  const validMarksheets = marksheets.filter((m) => m.published && !m.revoked);
  const issuedCertificates = certificates.filter((c) => c.status === "issued");

  if (issuedCertificates.length > 0 || status === "completed") {
    return {
      hasReliableData: true,
      percentage: 100,
      label:
        issuedCertificates.length > 0
          ? "Course & certification completed"
          : "Marked as completed",
      detail:
        issuedCertificates.length > 0
          ? `${issuedCertificates.length} issued certificate(s), ${validMarksheets.length} published marksheet(s)`
          : `${validMarksheets.length} published marksheet(s) recorded`,
    };
  }

  if (validMarksheets.length > 0) {
    const totalObtained = validMarksheets.reduce(
      (sum, m) => sum + (m.totalObtained || 0),
      0
    );
    const totalMax = validMarksheets.reduce((sum, m) => sum + (m.totalMax || 0), 0);
    const avgPct =
      totalMax > 0
        ? Math.max(0, Math.min(100, Math.round((totalObtained / totalMax) * 100)))
        : null;
    return {
      hasReliableData: avgPct !== null,
      percentage: avgPct,
      label: `${validMarksheets.length} published exam result${validMarksheets.length === 1 ? "" : "s"}`,
      detail:
        avgPct !== null
          ? `Average score ${avgPct}% across ${totalObtained} / ${totalMax} marks`
          : "Published marksheet recorded without max marks",
    };
  }

  return {
    hasReliableData: false,
    percentage: null,
    label: "No academic completion data yet",
    detail: "Academic progress updates once exams/marksheets or completion are recorded.",
  };
}

export function normalizeStudentTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = raw.trim().replace(/\s+/g, " ").slice(0, 32);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

export function computeFeeWaiverImpact(
  currentPendingPaise: number,
  waiverPaise: number
): { valid: boolean; appliedPaise: number; remainingPaise: number; error?: string } {
  const pending = Math.max(0, Math.round(currentPendingPaise));
  const waiver = Math.round(waiverPaise);
  if (!Number.isFinite(waiver) || waiver <= 0) {
    return {
      valid: false,
      appliedPaise: 0,
      remainingPaise: pending,
      error: "Waiver amount must be greater than zero.",
    };
  }
  if (waiver > pending) {
    return {
      valid: false,
      appliedPaise: 0,
      remainingPaise: pending,
      error: "Waiver cannot exceed the current remaining fee balance.",
    };
  }
  return {
    valid: true,
    appliedPaise: waiver,
    remainingPaise: pending - waiver,
  };
}
