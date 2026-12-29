import type {
  AttendanceHoliday,
  AttendanceRecord,
  AttendanceSessionStatus,
  AttendanceSettingsRecord,
  AttendanceStatus,
  BatchRecord,
} from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

export const DEFAULT_ATTENDANCE_SETTINGS: Omit<
  AttendanceSettingsRecord,
  "instituteId" | "updatedAt" | "updatedByUid"
> = {
  minRequiredPercentage: 75,
  workingDays: [1, 2, 3, 4, 5, 6], // Mon-Sat
  weeklyHolidays: [0], // Sun
  customHolidays: [],
  enableLateStatus: false,
  lateCountsAsPresent: true,
  leaveCountsInDenominator: false,
  allowPastDateEditing: true,
  pastDateEditWindowDays: 30,
  requireCorrectionReason: false,
  consecutiveAbsenceThreshold: 3,
  lowAttendanceThreshold: 75,
};

export const DAY_NAME_TO_INDEX: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

export const DAY_LABELS = [
  { index: 0, short: "Sun", full: "Sunday" },
  { index: 1, short: "Mon", full: "Monday" },
  { index: 2, short: "Tue", full: "Tuesday" },
  { index: 3, short: "Wed", full: "Wednesday" },
  { index: 4, short: "Thu", full: "Thursday" },
  { index: 5, short: "Fri", full: "Friday" },
  { index: 6, short: "Sat", full: "Saturday" },
] as const;

export function getTodayIst(now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(now);
}

export function getCurrentMonthIst(now = new Date()): string {
  return getTodayIst(now).slice(0, 7);
}

export function isValidDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function isValidMonthString(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function getDaysInMonth(month: string): string[] {
  if (!isValidMonthString(month)) return [];
  const [yearStr, monthStr] = month.split("-");
  const year = Number(yearStr);
  const monthNum = Number(monthStr);
  const count = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const days: string[] = [];
  for (let d = 1; d <= count; d += 1) {
    days.push(`${month}-${String(d).padStart(2, "0")}`);
  }
  return days;
}

export function getWeekdayIndex(date: string): number {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return 0;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function diffDays(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = toDate.slice(0, 10).split("-").map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function getHolidayForDate(
  date: string,
  settings: Pick<AttendanceSettingsRecord, "customHolidays">
): AttendanceHoliday | null {
  const normalized = date.slice(0, 10);
  return settings.customHolidays.find((h) => h.date === normalized) ?? null;
}

export function isWeeklyOff(
  date: string,
  settings: Pick<AttendanceSettingsRecord, "weeklyHolidays" | "workingDays">,
  batch?: Pick<BatchRecord, "workingDays"> | null
): boolean {
  const dayIdx = getWeekdayIndex(date);
  if (batch?.workingDays && batch.workingDays.length > 0) {
    const allowed = new Set(
      batch.workingDays
        .map((d) => DAY_NAME_TO_INDEX[d.trim().toLowerCase()])
        .filter((v): v is number => v !== undefined)
    );
    if (allowed.size > 0) {
      return !allowed.has(dayIdx);
    }
  }
  if (settings.weeklyHolidays?.length) {
    return settings.weeklyHolidays.includes(dayIdx);
  }
  return !settings.workingDays.includes(dayIdx);
}

export function isBatchMatch(
  student: Pick<StudentRecord, "batchId" | "batchName">,
  batch?: Pick<BatchRecord, "id" | "name"> | null
): boolean {
  if (!batch) return true;
  if (student.batchId && student.batchId === batch.id) return true;
  const targetName = batch.name.trim().toLowerCase();
  if (
    !student.batchId &&
    targetName &&
    student.batchName?.trim().toLowerCase() === targetName
  ) {
    return true;
  }
  return false;
}

export function getStudentEnrollmentStartDate(
  student: Pick<StudentRecord, "admissionDate" | "sessionFromDate" | "createdAt">
): string | null {
  const candidates = [
    student.admissionDate?.slice(0, 10),
    student.sessionFromDate?.slice(0, 10),
    student.createdAt?.slice(0, 10),
  ].filter((d): d is string => Boolean(d && isValidDateString(d)));
  if (candidates.length === 0) return null;
  return candidates.sort()[0] ?? null;
}

/**
 * Determines whether a student should appear in an attendance list for a specific date/batch.
 * - Excludes deleted and certificate-only students.
 * - Excludes students before their admission/session start date.
 * - Excludes completed students after their completionDate (or on current/future dates when completionDate missing).
 * - Excludes dropped/cancelled/inactive/disabled students after their statusEffectiveDate.
 */
export function isStudentEligibleForAttendance(
  student: Pick<
    StudentRecord,
    | "status"
    | "studentType"
    | "deletedAt"
    | "admissionDate"
    | "sessionFromDate"
    | "createdAt"
    | "completionDate"
    | "statusEffectiveDate"
    | "batchId"
    | "batchName"
  >,
  date: string,
  batch?: Pick<BatchRecord, "id" | "name"> | null
): boolean {
  if (student.deletedAt || student.status === "deleted") return false;
  if (student.studentType === "certificate_only") return false;
  if (batch && !isBatchMatch(student, batch)) return false;

  const target = date.slice(0, 10);
  const startDate = getStudentEnrollmentStartDate(student);
  if (startDate && target < startDate) {
    return false;
  }

  if (student.status === "completed") {
    const end = student.completionDate?.slice(0, 10);
    if (!end || target > end) return false;
  }

  if (
    student.status === "dropped" ||
    student.status === "cancelled" ||
    student.status === "inactive" ||
    student.status === "disabled"
  ) {
    const eff = student.statusEffectiveDate?.slice(0, 10);
    if (!eff || target > eff) return false;
  }

  return true;
}

export interface AttendanceCounts {
  present: number;
  absent: number;
  leave: number;
  late: number;
}

export function calculateAttendancePercentage(
  counts: AttendanceCounts,
  settings: Pick<
    AttendanceSettingsRecord,
    "lateCountsAsPresent" | "leaveCountsInDenominator"
  > = DEFAULT_ATTENDANCE_SETTINGS
): number | null {
  const effectivePresent =
    counts.present + (settings.lateCountsAsPresent ? counts.late : 0);
  const denominator =
    counts.present +
    counts.absent +
    counts.late +
    (settings.leaveCountsInDenominator ? counts.leave : 0);
  if (denominator <= 0) return null;
  return Math.round((effectivePresent / denominator) * 1000) / 10;
}

export function summarizeAttendanceRecords(
  records: Pick<AttendanceRecord, "status">[],
  settings: Pick<
    AttendanceSettingsRecord,
    "lateCountsAsPresent" | "leaveCountsInDenominator"
  > = DEFAULT_ATTENDANCE_SETTINGS
): AttendanceCounts & { totalMarked: number; percentage: number | null } {
  const counts: AttendanceCounts = { present: 0, absent: 0, leave: 0, late: 0 };
  for (const r of records) {
    if (r.status === "present") counts.present += 1;
    else if (r.status === "absent") counts.absent += 1;
    else if (r.status === "leave") counts.leave += 1;
    else if (r.status === "late") counts.late += 1;
  }
  return {
    ...counts,
    totalMarked: counts.present + counts.absent + counts.leave + counts.late,
    percentage: calculateAttendancePercentage(counts, settings),
  };
}

export function calculateConsecutiveAbsences(
  records: Pick<AttendanceRecord, "date" | "status">[]
): number {
  const sorted = [...records].sort((a, b) => b.date.localeCompare(a.date));
  let streak = 0;
  for (const r of sorted) {
    if (r.status === "absent") streak += 1;
    else break;
  }
  return streak;
}

export function getBatchAttendanceStatus(input: {
  eligibleCount: number;
  markedCount: number;
  isHoliday: boolean;
  isWeeklyOffDay: boolean;
  isCancelled?: boolean;
}): AttendanceSessionStatus {
  if (input.isCancelled) return "cancelled";
  if (input.isHoliday || input.isWeeklyOffDay) return "holiday";
  if (input.markedCount <= 0) return "not_started";
  if (input.eligibleCount > 0 && input.markedCount >= input.eligibleCount) {
    return "completed";
  }
  return "partially_marked";
}

export function statusShortCode(status: AttendanceStatus | undefined): string {
  if (status === "present") return "P";
  if (status === "absent") return "A";
  if (status === "leave") return "L";
  if (status === "late") return "LT";
  return "—";
}

export function csvEscape(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildAttendanceDocId(
  instituteId: string,
  batchId: string,
  studentId: string,
  date: string
): string {
  return `${instituteId}_${batchId}_${studentId}_${date}`;
}

export function normalizeAttendanceSettings(
  instituteId: string,
  raw?: Partial<AttendanceSettingsRecord> | null
): AttendanceSettingsRecord {
  return {
    instituteId,
    minRequiredPercentage:
      typeof raw?.minRequiredPercentage === "number"
        ? Math.min(100, Math.max(1, Math.round(raw.minRequiredPercentage)))
        : DEFAULT_ATTENDANCE_SETTINGS.minRequiredPercentage,
    workingDays:
      Array.isArray(raw?.workingDays) && raw.workingDays.length > 0
        ? [...new Set(raw.workingDays.filter((d) => d >= 0 && d <= 6))].sort()
        : [...DEFAULT_ATTENDANCE_SETTINGS.workingDays],
    weeklyHolidays: Array.isArray(raw?.weeklyHolidays)
      ? [...new Set(raw.weeklyHolidays.filter((d) => d >= 0 && d <= 6))].sort()
      : [...DEFAULT_ATTENDANCE_SETTINGS.weeklyHolidays],
    customHolidays: Array.isArray(raw?.customHolidays)
      ? raw.customHolidays
          .filter((h) => h && isValidDateString(h.date) && h.name?.trim())
          .sort((a, b) => a.date.localeCompare(b.date))
      : [],
    enableLateStatus: Boolean(raw?.enableLateStatus),
    lateCountsAsPresent:
      raw?.lateCountsAsPresent ?? DEFAULT_ATTENDANCE_SETTINGS.lateCountsAsPresent,
    leaveCountsInDenominator:
      raw?.leaveCountsInDenominator ??
      DEFAULT_ATTENDANCE_SETTINGS.leaveCountsInDenominator,
    allowPastDateEditing:
      raw?.allowPastDateEditing ?? DEFAULT_ATTENDANCE_SETTINGS.allowPastDateEditing,
    pastDateEditWindowDays:
      typeof raw?.pastDateEditWindowDays === "number"
        ? Math.min(365, Math.max(0, Math.round(raw.pastDateEditWindowDays)))
        : DEFAULT_ATTENDANCE_SETTINGS.pastDateEditWindowDays,
    requireCorrectionReason: Boolean(raw?.requireCorrectionReason),
    consecutiveAbsenceThreshold:
      typeof raw?.consecutiveAbsenceThreshold === "number"
        ? Math.min(30, Math.max(1, Math.round(raw.consecutiveAbsenceThreshold)))
        : DEFAULT_ATTENDANCE_SETTINGS.consecutiveAbsenceThreshold,
    lowAttendanceThreshold:
      typeof raw?.lowAttendanceThreshold === "number"
        ? Math.min(100, Math.max(1, Math.round(raw.lowAttendanceThreshold)))
        : DEFAULT_ATTENDANCE_SETTINGS.lowAttendanceThreshold,
    updatedAt: raw?.updatedAt ?? "",
    updatedByUid: raw?.updatedByUid ?? null,
  };
}
