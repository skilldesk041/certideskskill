/**
 * Parses a duration string (e.g. "12 Months", "6m", "1 Year", "18") into months.
 * Returns null if missing or invalid so callers never silently assign wrong dates.
 */
export function parseCourseDurationMonths(
  durationMonths?: number | null,
  durationLabel?: string | null
): number | null {
  if (
    typeof durationMonths === "number" &&
    Number.isFinite(durationMonths) &&
    durationMonths >= 1 &&
    durationMonths <= 120
  ) {
    return Math.round(durationMonths);
  }
  if (!durationLabel) return null;
  const trimmed = durationLabel.trim().toLowerCase();
  const yearMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*(?:yr|yrs|year|years)/);
  if (yearMatch?.[1]) {
    const months = Math.round(Number(yearMatch[1]) * 12);
    return months >= 1 ? months : null;
  }
  const monthMatch = trimmed.match(/(\d+)/);
  if (monthMatch?.[1]) {
    const months = Math.round(Number(monthMatch[1]));
    return months >= 1 && months <= 120 ? months : null;
  }
  return null;
}

/**
 * Calculates course Session To Date (YYYY-MM-DD) from Session From Date + durationMonths.
 * Example: 2026-09-01 + 12 months -> 2027-08-31 (inclusive 12-month session convention).
 */
export function computeCourseEndDate(
  startDateIso: string,
  durationMonths: number
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDateIso)) return null;
  if (!Number.isFinite(durationMonths) || durationMonths < 1) return null;

  const [y, m, d] = startDateIso.split("-").map(Number);
  if (!y || !m || !d) return null;

  const start = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(start.getTime())) return null;

  const end = new Date(Date.UTC(y, m - 1 + Math.round(durationMonths), d));
  end.setUTCDate(end.getUTCDate() - 1);

  return end.toISOString().slice(0, 10);
}

export interface CourseCountdownState {
  startDate: string | null;
  endDate: string | null;
  isCompleted: boolean;
  hasValidEndDate: boolean;
  remainingMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/**
 * Computes real-time remaining course duration from saved session/admission dates.
 * Clamps expired/completed countdowns to 0 (never negative).
 */
export function computeCourseCountdown(
  params: {
    sessionFromDate?: string | undefined;
    sessionToDate?: string | undefined;
    admissionDate?: string | undefined;
    createdAt?: string | undefined;
  },
  nowMs: number = Date.now()
): CourseCountdownState {
  const startDate =
    params.sessionFromDate ||
    params.admissionDate ||
    (params.createdAt ? params.createdAt.slice(0, 10) : null);
  const endDate = params.sessionToDate ?? null;

  if (!endDate || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return {
      startDate,
      endDate,
      isCompleted: true,
      hasValidEndDate: false,
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    };
  }

  const endMs = Date.parse(`${endDate}T23:59:59.999Z`);
  if (Number.isNaN(endMs)) {
    return {
      startDate,
      endDate,
      isCompleted: true,
      hasValidEndDate: false,
      remainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    };
  }

  const remainingMs = Math.max(0, endMs - nowMs);
  const isCompleted = remainingMs === 0;
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    startDate,
    endDate,
    isCompleted,
    hasValidEndDate: true,
    remainingMs,
    days,
    hours,
    minutes,
    seconds,
  };
}
