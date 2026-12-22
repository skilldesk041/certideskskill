import "server-only";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  feeFollowUpActivitiesCollection,
  feeFollowUpNotificationDeliveriesCollection,
  feeFollowUpRemindersCollection,
  feeFollowUpsCollection,
  feePaymentPromisesCollection,
  feePromiseAllocationsCollection,
  institutesCollection,
  studentsCollection,
  usersCollection,
} from "@/lib/firebase/firestore";
import { computeMonthlyDueBreakdown } from "@/lib/finance/monthly-dues";
import {
  addDaysToIsoDate,
  CALL_OUTCOME_LABELS,
  computeEffectiveFollowUpStatus,
  computeEffectivePromiseStatus,
  DEFAULT_FOLLOWUP_TIMEZONE,
  DELAY_REASON_LABELS,
  formatCsvCell,
  getMonthBounds,
  getTodayIsoInTz,
  getWeekBounds,
} from "@/lib/finance/fee-followups";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "./audit.service";
import type { SessionUser, StaffPermission } from "@/types/auth";
import type { StudentFeePlanRecord } from "@/types/academic";
import type {
  FeeFollowUpActivityRecord,
  FeeFollowUpCalendarDaySummary,
  FeeFollowUpDashboardMetrics,
  FeeFollowUpRecord,
  FeeFollowUpReportSummary,
  FeeFollowUpStudentRow,
  FeePaymentPromiseRecord,
  FeePromiseAllocationRecord,
  NotificationDeliveryRecord,
} from "@/types/fee-followups";
import type {
  CreateFollowUpInput,
  UpdateFollowUpTaskInput,
  UpdatePromiseInput,
} from "@/lib/validation/fee-followups";

function feePlansCol() {
  return getAdminFirestore().collection(
    "student_fee_plans"
  ) as CollectionReference<StudentFeePlanRecord>;
}

function notificationsCol() {
  return getAdminFirestore().collection("notifications");
}

function canFollowUp(
  actor: SessionUser,
  granular: StaffPermission,
  fallback: StaffPermission
): boolean {
  return hasStaffPermission(actor, granular) || hasStaffPermission(actor, fallback);
}

function requireFollowUpPermission(
  actor: SessionUser,
  granular: StaffPermission,
  fallback: StaffPermission
) {
  if (!canFollowUp(actor, granular, fallback)) {
    throw new AuthError(403, "FORBIDDEN", `Missing ${granular} permission.`);
  }
}

async function resolveStaffNameMap(instituteId: string): Promise<Map<string, string>> {
  const snap = await usersCollection().where("instituteId", "==", instituteId).get();
  const map = new Map<string, string>();
  for (const doc of snap.docs) {
    const u = doc.data();
    if (u.role === "institute_admin" || u.role === "staff") {
      map.set(u.uid || doc.id, u.displayName || u.email || "Staff");
    }
  }
  return map;
}

function buildMetricsFromRecords(params: {
  promises: FeePaymentPromiseRecord[];
  followUps: FeeFollowUpRecord[];
  allocations: FeePromiseAllocationRecord[];
  plans: StudentFeePlanRecord[];
  todayIso: string;
  monthKey: string;
}): FeeFollowUpDashboardMetrics {
  const { promises, followUps, allocations, plans, todayIso, monthKey } = params;
  const upcomingEnd = addDaysToIsoDate(todayIso, 7);
  const { start: monthStart, end: monthEnd } = getMonthBounds(monthKey);

  let todayPromisesCount = 0;
  let todayPromisesAmountPaise = 0;
  let upcomingPromisesCount = 0;
  let upcomingPromisesAmountPaise = 0;
  let missedPromisesCount = 0;
  let missedPromisesAmountPaise = 0;
  let monthExpectedAmountPaise = 0;
  let maturedPromisesCount = 0;
  let fulfilledPromisesCount = 0;

  const todayPromiseStudents = new Set<string>();
  const missedPromiseStudents = new Set<string>();

  for (const p of promises) {
    if (p.status === "cancelled" || p.status === "rescheduled") continue;
    const eff = computeEffectivePromiseStatus(p, todayIso);
    const remaining = Math.max(0, p.promisedAmountPaise - p.fulfilledAmountPaise);

    if (p.promiseDate === todayIso && remaining > 0) {
      todayPromiseStudents.add(p.studentId);
      todayPromisesAmountPaise += remaining;
    }
    if (p.promiseDate > todayIso && p.promiseDate <= upcomingEnd && remaining > 0) {
      upcomingPromisesCount += 1;
      upcomingPromisesAmountPaise += remaining;
    }
    if (eff === "missed" && remaining > 0) {
      missedPromiseStudents.add(p.studentId);
      missedPromisesAmountPaise += remaining;
    }
    if (p.promiseDate >= monthStart && p.promiseDate <= monthEnd && remaining > 0) {
      monthExpectedAmountPaise += remaining;
    }
    if (p.promiseDate <= todayIso) {
      maturedPromisesCount += 1;
      if (eff === "fulfilled") {
        fulfilledPromisesCount += 1;
      }
    }
  }
  todayPromisesCount = todayPromiseStudents.size;
  missedPromisesCount = missedPromiseStudents.size;

  let todayFollowUpsPending = 0;
  let todayFollowUpsCompleted = 0;
  for (const f of followUps) {
    const eff = computeEffectiveFollowUpStatus(f, todayIso);
    if (f.nextFollowUpDate === todayIso) {
      if (eff === "completed") todayFollowUpsCompleted += 1;
      else if (eff !== "cancelled") todayFollowUpsPending += 1;
    } else if (
      eff === "completed" &&
      f.resolvedAt &&
      f.resolvedAt.slice(0, 10) === todayIso
    ) {
      todayFollowUpsCompleted += 1;
    }
  }

  let monthRecoveredAmountPaise = 0;
  for (const a of allocations) {
    if (a.status !== "allocated") continue;
    const allocDay = (a.createdAt || "").slice(0, 10);
    if (allocDay >= monthStart && allocDay <= monthEnd) {
      monthRecoveredAmountPaise += a.amountPaise;
    }
  }

  let totalRemainingCourseFeePaise = 0;
  let totalOverdueFeePaise = 0;
  const nowDate = new Date();
  for (const plan of plans) {
    if (plan.pendingPaise > 0) {
      totalRemainingCourseFeePaise += plan.pendingPaise;
      const bd = computeMonthlyDueBreakdown(plan, nowDate);
      totalOverdueFeePaise += bd.overduePaise;
    }
  }

  const fulfillmentRatePercent =
    maturedPromisesCount > 0
      ? Math.round((fulfilledPromisesCount / maturedPromisesCount) * 100)
      : 0;

  return {
    todayPromisesCount,
    todayPromisesAmountPaise,
    todayFollowUpsPending,
    todayFollowUpsCompleted,
    upcomingPromisesCount,
    upcomingPromisesAmountPaise,
    missedPromisesCount,
    missedPromisesAmountPaise,
    monthExpectedAmountPaise,
    monthRecoveredAmountPaise,
    fulfillmentRatePercent,
    maturedPromisesCount,
    fulfilledPromisesCount,
    actionableDueTodayCount: todayFollowUpsPending + todayPromisesCount,
    totalRemainingCourseFeePaise,
    totalOverdueFeePaise,
  };
}

export async function getFeeFollowUpBadgeCount(actor: SessionUser): Promise<number> {
  if (!canFollowUp(actor, "fee_followups:view", "fees:read")) return 0;
  const institute = await resolveAuthorizedInstitute(actor);
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);

  const [followUpsSnap, promisesSnap] = await Promise.all([
    feeFollowUpsCollection().where("instituteId", "==", institute.id).get(),
    feePaymentPromisesCollection().where("instituteId", "==", institute.id).get(),
  ]);

  let pendingFollowUps = 0;
  for (const d of followUpsSnap.docs) {
    const f = d.data();
    const eff = computeEffectiveFollowUpStatus(f, todayIso);
    if (f.nextFollowUpDate === todayIso && eff !== "completed" && eff !== "cancelled") {
      pendingFollowUps += 1;
    }
  }

  const duePromiseStudents = new Set<string>();
  for (const d of promisesSnap.docs) {
    const p = d.data();
    if (p.status === "cancelled" || p.status === "rescheduled") continue;
    const rem = Math.max(0, p.promisedAmountPaise - p.fulfilledAmountPaise);
    if (rem > 0 && p.promiseDate === todayIso) {
      duePromiseStudents.add(p.studentId);
    }
  }

  return pendingFollowUps + duePromiseStudents.size;
}

export interface FeeFollowUpsListParams {
  tab?: string | undefined;
  search?: string | undefined;
  course?: string | undefined;
  batch?: string | undefined;
  studentStatus?: string | undefined;
  followUpStatus?: string | undefined;
  promiseStatus?: string | undefined;
  contactMethod?: string | undefined;
  assignedTo?: string | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  month?: string | undefined; // YYYY-MM
  minPendingRupees?: number | undefined;
  maxPendingRupees?: number | undefined;
  sortBy?: string | undefined;
  sortDir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  includeCalendar?: boolean | undefined;
  includeReports?: boolean | undefined;
}

export async function getFeeFollowUpsOverview(
  actor: SessionUser,
  params: FeeFollowUpsListParams = {}
) {
  requireFollowUpPermission(actor, "fee_followups:view", "fees:read");
  const institute = await resolveAuthorizedInstitute(actor);
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);
  const activeMonth =
    params.month && /^\d{4}-\d{2}$/.test(params.month)
      ? params.month
      : todayIso.slice(0, 7);

  const [
    studentsSnap,
    plansSnap,
    followUpsSnap,
    promisesSnap,
    allocationsSnap,
    staffMap,
  ] = await Promise.all([
    studentsCollection().where("instituteId", "==", institute.id).get(),
    feePlansCol().where("instituteId", "==", institute.id).get(),
    feeFollowUpsCollection().where("instituteId", "==", institute.id).get(),
    feePaymentPromisesCollection().where("instituteId", "==", institute.id).get(),
    feePromiseAllocationsCollection().where("instituteId", "==", institute.id).get(),
    resolveStaffNameMap(institute.id),
  ]);

  const students = studentsSnap.docs
    .map((d) => d.data())
    .filter((s) => s.status !== "deleted");
  const plans = plansSnap.docs.map((d) => d.data());
  const followUps = followUpsSnap.docs.map((d) => d.data());
  const promises = promisesSnap.docs.map((d) => d.data());
  const allocations = allocationsSnap.docs.map((d) => d.data());

  const planByStudent = new Map<string, StudentFeePlanRecord>();
  for (const plan of plans) planByStudent.set(plan.studentId, plan);

  const followUpsByStudent = new Map<string, FeeFollowUpRecord[]>();
  for (const f of followUps) {
    const arr = followUpsByStudent.get(f.studentId) ?? [];
    arr.push(f);
    followUpsByStudent.set(f.studentId, arr);
  }

  const promisesByStudent = new Map<string, FeePaymentPromiseRecord[]>();
  for (const p of promises) {
    const arr = promisesByStudent.get(p.studentId) ?? [];
    arr.push(p);
    promisesByStudent.set(p.studentId, arr);
  }

  const nowDate = new Date();
  const rows: FeeFollowUpStudentRow[] = [];

  for (const st of students) {
    const plan = planByStudent.get(st.id);
    const stFollowUps = (followUpsByStudent.get(st.id) ?? []).sort((a, b) =>
      b.contactAt.localeCompare(a.contactAt)
    );
    const stPromises = (promisesByStudent.get(st.id) ?? []).sort((a, b) =>
      a.promiseDate.localeCompare(b.promiseDate)
    );

    const remainingFeePaise = Math.max(0, plan?.pendingPaise ?? 0);
    // Include students who have pending fees OR any follow-up/promise history
    if (remainingFeePaise <= 0 && stFollowUps.length === 0 && stPromises.length === 0) {
      continue;
    }

    const bd = plan ? computeMonthlyDueBreakdown(plan, nowDate) : null;
    const latestFollowUp = stFollowUps[0] ?? null;

    const openPromises = stPromises.filter((p) => {
      const eff = computeEffectivePromiseStatus(p, todayIso);
      return (
        eff === "active" ||
        eff === "due_today" ||
        eff === "missed" ||
        eff === "partially_fulfilled"
      );
    });
    const activePromisedPaise = openPromises.reduce(
      (sum, p) => sum + Math.max(0, p.promisedAmountPaise - p.fulfilledAmountPaise),
      0
    );
    const primaryPromise =
      openPromises.find((p) => computeEffectivePromiseStatus(p, todayIso) === "missed") ??
      openPromises.find(
        (p) => computeEffectivePromiseStatus(p, todayIso) === "due_today"
      ) ??
      openPromises[0] ??
      stPromises[stPromises.length - 1] ??
      null;

    const openFollowUp = stFollowUps.find((f) => {
      const eff = computeEffectiveFollowUpStatus(f, todayIso);
      return eff === "overdue" || eff === "due_today" || eff === "pending";
    });
    const nextFollowUpDate =
      stFollowUps
        .filter(
          (f) =>
            f.nextFollowUpDate && f.status !== "completed" && f.status !== "cancelled"
        )
        .map((f) => f.nextFollowUpDate!)
        .sort()[0] ?? null;

    const followUpStatus = latestFollowUp
      ? computeEffectiveFollowUpStatus(openFollowUp ?? latestFollowUp, todayIso)
      : "never_contacted";

    const promiseStatus = primaryPromise
      ? computeEffectivePromiseStatus(primaryPromise, todayIso)
      : null;

    rows.push({
      studentId: st.id,
      studentCode: st.studentCode,
      fullName: st.fullName,
      photoUrl: st.photoUrl || st.photoDataUrl || null,
      phone: st.phone,
      guardianPhone: st.guardianPhone || null,
      guardianName: st.guardianName || null,
      courseId: st.courseId ?? null,
      courseName: st.courseName,
      batchId: st.batchId ?? null,
      batchName: st.batchName,
      studentStatus: st.status,
      totalCourseFeePaise: plan?.totalFeePaise ?? 0,
      totalPaidPaise: plan?.paidPaise ?? 0,
      remainingFeePaise,
      overdueFeePaise: bd?.overduePaise ?? 0,
      activePromisedPaise,
      latestContactAt: latestFollowUp?.contactAt ?? null,
      latestOutcome: latestFollowUp?.callOutcome ?? null,
      nextFollowUpDate,
      nextPromiseDate: primaryPromise?.promiseDate ?? null,
      assignedTo: latestFollowUp?.assignedTo ?? primaryPromise?.assignedTo ?? null,
      assignedToName:
        latestFollowUp?.assignedToName ?? primaryPromise?.assignedToName ?? null,
      followUpStatus,
      promiseStatus,
      latestFollowUpId: latestFollowUp?.id ?? null,
      activePromiseId: openPromises[0]?.id ?? null,
      totalFollowUps: stFollowUps.length,
      totalPromises: stPromises.length,
    });
  }

  // Tab filtering
  const tab = params.tab || "overview";
  const weekBounds = getWeekBounds(todayIso);
  const monthBounds = getMonthBounds(activeMonth);
  const upcomingEnd = addDaysToIsoDate(todayIso, 7);

  let filtered = rows.filter((row) => {
    if (tab === "all_followups") {
      if (row.totalFollowUps === 0) return false;
    } else if (tab === "today_followups") {
      if (row.nextFollowUpDate !== todayIso) return false;
    } else if (tab === "today_promises") {
      if (row.nextPromiseDate !== todayIso || row.activePromisedPaise <= 0) return false;
    } else if (tab === "upcoming") {
      const hasUpcomingPromise =
        row.nextPromiseDate &&
        row.nextPromiseDate > todayIso &&
        row.nextPromiseDate <= upcomingEnd &&
        row.activePromisedPaise > 0;
      const hasUpcomingFollowUp =
        row.nextFollowUpDate &&
        row.nextFollowUpDate > todayIso &&
        row.nextFollowUpDate <= upcomingEnd;
      if (!hasUpcomingPromise && !hasUpcomingFollowUp) return false;
    } else if (tab === "missed_promises") {
      if (row.promiseStatus !== "missed") return false;
    } else if (tab === "this_week") {
      const pIn =
        row.nextPromiseDate &&
        row.nextPromiseDate >= weekBounds.start &&
        row.nextPromiseDate <= weekBounds.end;
      const fIn =
        row.nextFollowUpDate &&
        row.nextFollowUpDate >= weekBounds.start &&
        row.nextFollowUpDate <= weekBounds.end;
      if (!pIn && !fIn) return false;
    } else if (tab === "this_month") {
      const pIn =
        row.nextPromiseDate &&
        row.nextPromiseDate >= monthBounds.start &&
        row.nextPromiseDate <= monthBounds.end;
      const fIn =
        row.nextFollowUpDate &&
        row.nextFollowUpDate >= monthBounds.start &&
        row.nextFollowUpDate <= monthBounds.end;
      if (!pIn && !fIn) return false;
    } else if (tab === "resolved") {
      if (
        row.followUpStatus !== "completed" &&
        row.promiseStatus !== "fulfilled" &&
        row.remainingFeePaise > 0
      ) {
        return false;
      }
      if (row.totalFollowUps === 0 && row.totalPromises === 0) return false;
    }
    return true;
  });

  // Search & facet filtering
  const q = params.search?.trim().toLowerCase() ?? "";
  if (q) {
    filtered = filtered.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        (r.guardianPhone ?? "").toLowerCase().includes(q) ||
        r.courseName.toLowerCase().includes(q) ||
        r.batchName.toLowerCase().includes(q)
    );
  }
  if (params.course && params.course !== "all") {
    filtered = filtered.filter((r) => r.courseName === params.course);
  }
  if (params.batch && params.batch !== "all") {
    filtered = filtered.filter((r) => r.batchName === params.batch);
  }
  if (params.studentStatus && params.studentStatus !== "all") {
    filtered = filtered.filter((r) => r.studentStatus === params.studentStatus);
  }
  if (params.followUpStatus && params.followUpStatus !== "all") {
    filtered = filtered.filter((r) => r.followUpStatus === params.followUpStatus);
  }
  if (params.promiseStatus && params.promiseStatus !== "all") {
    filtered = filtered.filter((r) => r.promiseStatus === params.promiseStatus);
  }
  if (params.contactMethod && params.contactMethod !== "all") {
    filtered = filtered.filter((r) => {
      const list = followUpsByStudent.get(r.studentId) ?? [];
      return list.some((f) => f.contactMethod === params.contactMethod);
    });
  }
  if (params.assignedTo && params.assignedTo !== "all") {
    filtered = filtered.filter((r) => r.assignedTo === params.assignedTo);
  }
  if (params.dateFrom) {
    filtered = filtered.filter(
      (r) =>
        (r.nextFollowUpDate && r.nextFollowUpDate >= params.dateFrom!) ||
        (r.nextPromiseDate && r.nextPromiseDate >= params.dateFrom!)
    );
  }
  if (params.dateTo) {
    filtered = filtered.filter(
      (r) =>
        (r.nextFollowUpDate && r.nextFollowUpDate <= params.dateTo!) ||
        (r.nextPromiseDate && r.nextPromiseDate <= params.dateTo!)
    );
  }
  if (
    typeof params.minPendingRupees === "number" &&
    Number.isFinite(params.minPendingRupees)
  ) {
    const minP = Math.round(params.minPendingRupees * 100);
    filtered = filtered.filter((r) => r.remainingFeePaise >= minP);
  }
  if (
    typeof params.maxPendingRupees === "number" &&
    Number.isFinite(params.maxPendingRupees)
  ) {
    const maxP = Math.round(params.maxPendingRupees * 100);
    filtered = filtered.filter((r) => r.remainingFeePaise <= maxP);
  }

  // Sorting
  const sortBy = params.sortBy || "priority";
  const dir = params.sortDir === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    if (sortBy === "name") return dir * a.fullName.localeCompare(b.fullName);
    if (sortBy === "remaining") return dir * (a.remainingFeePaise - b.remainingFeePaise);
    if (sortBy === "overdue") return dir * (a.overdueFeePaise - b.overdueFeePaise);
    if (sortBy === "promised")
      return dir * (a.activePromisedPaise - b.activePromisedPaise);
    if (sortBy === "promise_date") {
      return (
        dir *
        (a.nextPromiseDate || "9999-99-99").localeCompare(
          b.nextPromiseDate || "9999-99-99"
        )
      );
    }
    if (sortBy === "next_followup") {
      return (
        dir *
        (a.nextFollowUpDate || "9999-99-99").localeCompare(
          b.nextFollowUpDate || "9999-99-99"
        )
      );
    }
    // Default priority sort: missed > due_today > overdue > pending amount
    const rank = (r: FeeFollowUpStudentRow) => {
      if (r.promiseStatus === "missed") return 0;
      if (r.promiseStatus === "due_today" || r.followUpStatus === "due_today") return 1;
      if (r.followUpStatus === "overdue") return 2;
      if (r.overdueFeePaise > 0) return 3;
      if (r.remainingFeePaise > 0) return 4;
      return 5;
    };
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return b.remainingFeePaise - a.remainingFeePaise;
  });

  // Server-side pagination
  const pageSize = Math.min(Math.max(params.pageSize ?? 20, 5), 100);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(params.page ?? 1, 1), totalPages);
  const paginatedRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const metrics = buildMetricsFromRecords({
    promises,
    followUps,
    allocations,
    plans,
    todayIso,
    monthKey: activeMonth,
  });

  // Lazy Calendar computation
  let calendarDays: FeeFollowUpCalendarDaySummary[] | undefined;
  let calendarSummary:
    | {
        monthKey: string;
        expectedPaise: number;
        recoveredPaise: number;
        remainingPromisedPaise: number;
        missedPromisedPaise: number;
        fulfillmentRatePercent: number;
      }
    | undefined;

  if (params.includeCalendar || tab === "calendar") {
    const dayMap = new Map<string, FeeFollowUpCalendarDaySummary>();
    const ensureDay = (date: string): FeeFollowUpCalendarDaySummary => {
      let existing = dayMap.get(date);
      if (!existing) {
        existing = {
          date,
          promiseCount: 0,
          expectedAmountPaise: 0,
          followUpCount: 0,
          missedCount: 0,
          items: [],
        };
        dayMap.set(date, existing);
      }
      return existing;
    };

    let expectedPaise = 0;
    let recoveredPaise = 0;
    let remainingPromisedPaise = 0;
    let missedPromisedPaise = 0;
    let matured = 0;
    let fulfilled = 0;

    for (const p of promises) {
      if (p.status === "cancelled" || p.status === "rescheduled") continue;
      if (p.promiseDate < monthBounds.start || p.promiseDate > monthBounds.end) continue;
      const eff = computeEffectivePromiseStatus(p, todayIso);
      const rem = Math.max(0, p.promisedAmountPaise - p.fulfilledAmountPaise);
      expectedPaise += p.promisedAmountPaise;
      recoveredPaise += p.fulfilledAmountPaise;
      remainingPromisedPaise += rem;
      if (eff === "missed") missedPromisedPaise += rem;
      if (p.promiseDate <= todayIso) {
        matured += 1;
        if (eff === "fulfilled") fulfilled += 1;
      }

      const day = ensureDay(p.promiseDate);
      day.promiseCount += 1;
      day.expectedAmountPaise += rem;
      if (eff === "missed") day.missedCount += 1;
      day.items.push({
        kind: "promise",
        id: p.id,
        studentId: p.studentId,
        studentCode: p.studentCode,
        studentName: p.studentName,
        courseName: p.courseName,
        amountPaise: rem > 0 ? rem : p.promisedAmountPaise,
        status: eff,
        assignedToName: p.assignedToName,
        ...(p.notes ? { notes: p.notes } : {}),
      });
    }

    for (const f of followUps) {
      if (!f.nextFollowUpDate) continue;
      if (
        f.nextFollowUpDate < monthBounds.start ||
        f.nextFollowUpDate > monthBounds.end
      ) {
        continue;
      }
      const eff = computeEffectiveFollowUpStatus(f, todayIso);
      const day = ensureDay(f.nextFollowUpDate);
      day.followUpCount += 1;
      day.items.push({
        kind: "followup",
        id: f.id,
        studentId: f.studentId,
        studentCode: f.studentCode,
        studentName: f.studentName,
        courseName: f.courseName,
        status: eff,
        assignedToName: f.assignedToName,
        notes: f.nextAction || f.notes,
      });
    }

    calendarDays = Array.from(dayMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    calendarSummary = {
      monthKey: activeMonth,
      expectedPaise,
      recoveredPaise,
      remainingPromisedPaise,
      missedPromisedPaise,
      fulfillmentRatePercent: matured > 0 ? Math.round((fulfilled / matured) * 100) : 0,
    };
  }

  // Lazy Reports computation
  let report: FeeFollowUpReportSummary | undefined;
  if (params.includeReports || tab === "reports") {
    const monthPromises = promises.filter(
      (p) =>
        p.status !== "cancelled" &&
        p.status !== "rescheduled" &&
        p.promiseDate >= monthBounds.start &&
        p.promiseDate <= monthBounds.end
    );
    const monthFollowUps = followUps.filter(
      (f) =>
        f.contactAt.slice(0, 10) >= monthBounds.start &&
        f.contactAt.slice(0, 10) <= monthBounds.end
    );

    const byCourseMap = new Map<
      string,
      {
        courseName: string;
        promises: number;
        promisedPaise: number;
        recoveredPaise: number;
        missedPaise: number;
      }
    >();
    const byBatchMap = new Map<
      string,
      {
        batchName: string;
        promises: number;
        promisedPaise: number;
        recoveredPaise: number;
        missedPaise: number;
      }
    >();
    const byStaffMap = new Map<
      string,
      {
        staffUid: string;
        staffName: string;
        followUps: number;
        promisesCreated: number;
        promisedPaise: number;
        recoveredPaise: number;
      }
    >();
    const byReasonMap = new Map<string, number>();

    let expectedPaise = 0;
    let recoveredPaise = 0;
    let remainingPromisedPaise = 0;
    let missedPromisedPaise = 0;
    let matured = 0;
    let fulfilled = 0;

    for (const p of monthPromises) {
      const eff = computeEffectivePromiseStatus(p, todayIso);
      const rem = Math.max(0, p.promisedAmountPaise - p.fulfilledAmountPaise);
      expectedPaise += p.promisedAmountPaise;
      recoveredPaise += p.fulfilledAmountPaise;
      remainingPromisedPaise += rem;
      if (eff === "missed") missedPromisedPaise += rem;
      if (p.promiseDate <= todayIso) {
        matured += 1;
        if (eff === "fulfilled") fulfilled += 1;
      }

      const cKey = p.courseName || "Unassigned";
      const cRow = byCourseMap.get(cKey) ?? {
        courseName: cKey,
        promises: 0,
        promisedPaise: 0,
        recoveredPaise: 0,
        missedPaise: 0,
      };
      cRow.promises += 1;
      cRow.promisedPaise += p.promisedAmountPaise;
      cRow.recoveredPaise += p.fulfilledAmountPaise;
      if (eff === "missed") cRow.missedPaise += rem;
      byCourseMap.set(cKey, cRow);

      const bKey = p.batchName || "Unassigned";
      const bRow = byBatchMap.get(bKey) ?? {
        batchName: bKey,
        promises: 0,
        promisedPaise: 0,
        recoveredPaise: 0,
        missedPaise: 0,
      };
      bRow.promises += 1;
      bRow.promisedPaise += p.promisedAmountPaise;
      bRow.recoveredPaise += p.fulfilledAmountPaise;
      if (eff === "missed") bRow.missedPaise += rem;
      byBatchMap.set(bKey, bRow);

      const sRow = byStaffMap.get(p.assignedTo) ?? {
        staffUid: p.assignedTo,
        staffName: p.assignedToName || staffMap.get(p.assignedTo) || "Staff",
        followUps: 0,
        promisesCreated: 0,
        promisedPaise: 0,
        recoveredPaise: 0,
      };
      sRow.promisesCreated += 1;
      sRow.promisedPaise += p.promisedAmountPaise;
      sRow.recoveredPaise += p.fulfilledAmountPaise;
      byStaffMap.set(p.assignedTo, sRow);
    }

    for (const f of monthFollowUps) {
      const sRow = byStaffMap.get(f.createdBy) ?? {
        staffUid: f.createdBy,
        staffName: f.createdByName || staffMap.get(f.createdBy) || "Staff",
        followUps: 0,
        promisesCreated: 0,
        promisedPaise: 0,
        recoveredPaise: 0,
      };
      sRow.followUps += 1;
      byStaffMap.set(f.createdBy, sRow);

      const rLabel =
        f.delayReason === "other" && f.customDelayReason
          ? f.customDelayReason
          : (DELAY_REASON_LABELS[f.delayReason] ?? f.delayReason);
      byReasonMap.set(rLabel, (byReasonMap.get(rLabel) ?? 0) + 1);
    }

    report = {
      monthKey: activeMonth,
      expectedPaise,
      recoveredPaise,
      remainingPromisedPaise,
      missedPromisedPaise,
      fulfillmentRatePercent: matured > 0 ? Math.round((fulfilled / matured) * 100) : 0,
      byCourse: Array.from(byCourseMap.values()).sort(
        (a, b) => b.promisedPaise - a.promisedPaise
      ),
      byBatch: Array.from(byBatchMap.values()).sort(
        (a, b) => b.promisedPaise - a.promisedPaise
      ),
      byStaff: Array.from(byStaffMap.values()).sort((a, b) => b.followUps - a.followUps),
      byDelayReason: Array.from(byReasonMap.entries())
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count),
    };
  }

  return {
    instituteName: institute.name,
    todayIso,
    activeMonth,
    metrics,
    rows: paginatedRows,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
    },
    filters: {
      courses: Array.from(new Set(rows.map((r) => r.courseName).filter(Boolean))).sort(),
      batches: Array.from(new Set(rows.map((r) => r.batchName).filter(Boolean))).sort(),
      staff: Array.from(staffMap.entries()).map(([uid, name]) => ({ uid, name })),
    },
    calendarDays,
    calendarSummary,
    report,
  };
}

export async function getStudentFollowUpDetail(actor: SessionUser, studentId: string) {
  requireFollowUpPermission(actor, "fee_followups:view", "fees:read");
  const institute = await resolveAuthorizedInstitute(actor);
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);

  const studentSnap = await studentsCollection().doc(studentId).get();
  const student = studentSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  const [
    plansSnap,
    followUpsSnap,
    promisesSnap,
    activitiesSnap,
    remindersSnap,
    staffMap,
  ] = await Promise.all([
    feePlansCol()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", studentId)
      .get(),
    feeFollowUpsCollection()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", studentId)
      .get(),
    feePaymentPromisesCollection()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", studentId)
      .get(),
    feeFollowUpActivitiesCollection()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", studentId)
      .get(),
    feeFollowUpRemindersCollection()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", studentId)
      .get(),
    resolveStaffNameMap(institute.id),
  ]);

  const plan = plansSnap.docs[0]?.data() ?? null;
  const breakdown = plan ? computeMonthlyDueBreakdown(plan) : null;

  const followUps = followUpsSnap.docs
    .map((d) => {
      const f = d.data();
      return {
        ...f,
        status: computeEffectiveFollowUpStatus(f, todayIso),
      };
    })
    .sort((a, b) => b.contactAt.localeCompare(a.contactAt));

  const promises = promisesSnap.docs
    .map((d) => {
      const p = d.data();
      return {
        ...p,
        status: computeEffectivePromiseStatus(p, todayIso),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const activities = activitiesSnap.docs
    .map((d) => d.data())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const reminders = remindersSnap.docs
    .map((d) => d.data())
    .filter((r) => r.status === "pending" || r.status === "triggered")
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  const fulfilledPromises = promises.filter((p) => p.status === "fulfilled").length;
  const missedPromises = promises.filter((p) => p.status === "missed").length;
  const recoveredFromPromisesPaise = promises.reduce(
    (sum, p) => sum + p.fulfilledAmountPaise,
    0
  );

  return {
    instituteName: institute.name,
    todayIso,
    student: {
      id: student.id,
      studentCode: student.studentCode,
      fullName: student.fullName,
      phone: student.phone,
      guardianName: student.guardianName ?? "",
      guardianPhone: student.guardianPhone ?? "",
      courseName: student.courseName,
      batchName: student.batchName,
      status: student.status,
      photoUrl: student.photoUrl || student.photoDataUrl || null,
    },
    fee: {
      totalFeePaise: plan?.totalFeePaise ?? 0,
      paidPaise: plan?.paidPaise ?? 0,
      pendingPaise: plan?.pendingPaise ?? 0,
      overduePaise: breakdown?.overduePaise ?? 0,
      installments: breakdown?.installments ?? [],
    },
    stats: {
      totalPromises: promises.length,
      fulfilledPromises,
      missedPromises,
      recoveredFromPromisesPaise,
      totalFollowUps: followUps.length,
    },
    followUps,
    promises,
    activities,
    reminders,
    staff: Array.from(staffMap.entries()).map(([uid, name]) => ({ uid, name })),
  };
}

export async function createFeeFollowUp(actor: SessionUser, input: CreateFollowUpInput) {
  requireFollowUpPermission(actor, "fee_followups:create", "fees:write");
  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);
  const nowIso = new Date().toISOString();

  const [studentSnap, plansSnap, staffMap, existingPromisesSnap] = await Promise.all([
    studentsCollection().doc(input.studentId).get(),
    feePlansCol()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", input.studentId)
      .get(),
    resolveStaffNameMap(institute.id),
    feePaymentPromisesCollection()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", input.studentId)
      .get(),
  ]);

  const student = studentSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  const plan = plansSnap.docs[0]?.data() ?? null;
  const eligiblePendingPaise = Math.max(0, plan?.pendingPaise ?? 0);

  const actorName = staffMap.get(actor.uid) || actor.email || "Admin";
  const assignedTo =
    input.assignedTo && staffMap.has(input.assignedTo) ? input.assignedTo : actor.uid;
  const assignedToName = staffMap.get(assignedTo) || actorName;

  const existingPromises = existingPromisesSnap.docs.map((d) => d.data());
  let promisedAmountPaise = 0;

  if (input.createPromise) {
    if (!input.promisedAmountRupees || !input.promiseDate) {
      throw new AuthError(
        400,
        "VALIDATION_ERROR",
        "Promised amount and promise date are required when creating a payment promise."
      );
    }
    promisedAmountPaise = Math.round(input.promisedAmountRupees * 100);
    if (eligiblePendingPaise > 0 && promisedAmountPaise > eligiblePendingPaise) {
      throw new AuthError(
        400,
        "PROMISE_EXCEEDS_BALANCE",
        `Promised amount (₹${(promisedAmountPaise / 100).toFixed(2)}) exceeds eligible outstanding balance (₹${(eligiblePendingPaise / 100).toFixed(2)}).`
      );
    }

    // Prevent duplicate active promises covering the same outstanding fee amount / installments
    const requestedLabels = new Set(
      (input.installmentLabels ?? []).map((l) => l.trim().toLowerCase()).filter(Boolean)
    );
    const activePromisedAlready = existingPromises
      .filter((p) => {
        const eff = computeEffectivePromiseStatus(p, todayIso);
        return (
          eff === "active" ||
          eff === "due_today" ||
          eff === "missed" ||
          eff === "partially_fulfilled"
        );
      })
      .reduce(
        (sum, p) => sum + Math.max(0, p.promisedAmountPaise - p.fulfilledAmountPaise),
        0
      );

    if (requestedLabels.size > 0) {
      const overlapping = existingPromises.find((p) => {
        const eff = computeEffectivePromiseStatus(p, todayIso);
        if (eff !== "active" && eff !== "due_today" && eff !== "partially_fulfilled") {
          return false;
        }
        return p.installmentLabels.some((lbl) =>
          requestedLabels.has(lbl.trim().toLowerCase())
        );
      });
      if (overlapping) {
        throw new AuthError(
          409,
          "DUPLICATE_PROMISE",
          `An active payment promise (${overlapping.promiseDate}) already covers the selected installment.`
        );
      }
    } else if (
      eligiblePendingPaise > 0 &&
      activePromisedAlready + promisedAmountPaise > eligiblePendingPaise
    ) {
      throw new AuthError(
        409,
        "DUPLICATE_PROMISE",
        `Combined active promises would exceed remaining fee balance (₹${(eligiblePendingPaise / 100).toFixed(2)}). Reschedule or cancel an existing promise first.`
      );
    }
  }

  const followUpId = generateId("FFU");
  const promiseId = input.createPromise ? generateId("FPR") : null;
  const contactAt = input.contactAt ? new Date(input.contactAt).toISOString() : nowIso;

  const followUpRecord: FeeFollowUpRecord = {
    id: followUpId,
    instituteId: institute.id,
    studentId: student.id,
    studentCode: student.studentCode,
    studentName: student.fullName,
    courseId: student.courseId ?? null,
    courseName: student.courseName,
    batchId: student.batchId ?? null,
    batchName: student.batchName,
    contactAt,
    contactMethod: input.contactMethod,
    contactedPerson: input.contactedPerson,
    callOutcome: input.callOutcome,
    delayReason: input.delayReason,
    customDelayReason: input.customDelayReason?.trim() || null,
    notes: input.notes.trim(),
    nextAction: input.nextAction?.trim() || null,
    nextFollowUpDate: input.nextFollowUpDate || null,
    reminderTime: input.reminderTime || "10:00",
    reminderEnabled: input.reminderEnabled ?? Boolean(input.nextFollowUpDate),
    reminderPriority: input.reminderPriority ?? "normal",
    status: input.nextFollowUpDate
      ? input.nextFollowUpDate === todayIso
        ? "due_today"
        : input.nextFollowUpDate < todayIso
          ? "overdue"
          : "pending"
      : "completed",
    resolvedAt: input.nextFollowUpDate ? null : nowIso,
    resolvedBy: input.nextFollowUpDate ? null : actor.uid,
    resolutionNote: null,
    linkedPromiseId: promiseId,
    revisionOfId: null,
    createdBy: actor.uid,
    createdByName: actorName,
    assignedTo,
    assignedToName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let promiseRecord: FeePaymentPromiseRecord | null = null;
  if (input.createPromise && promiseId && input.promiseDate) {
    promiseRecord = {
      id: promiseId,
      instituteId: institute.id,
      studentId: student.id,
      studentCode: student.studentCode,
      studentName: student.fullName,
      courseId: student.courseId ?? null,
      courseName: student.courseName,
      batchId: student.batchId ?? null,
      batchName: student.batchName,
      followUpId,
      promisedAmountPaise,
      fulfilledAmountPaise: 0,
      outstandingAmountPaise: promisedAmountPaise,
      promiseDate: input.promiseDate,
      preferredMethod: input.preferredMethod || null,
      installmentLabels: input.installmentLabels ?? [],
      notes: input.promiseNotes?.trim() || null,
      status: input.promiseDate === todayIso ? "due_today" : "active",
      rescheduledFromId: null,
      rescheduledToId: null,
      rescheduleReason: null,
      cancellationReason: null,
      cancelledAt: null,
      fulfilledAt: null,
      missedAt: null,
      idempotencyKey: input.idempotencyKey ?? null,
      createdBy: actor.uid,
      createdByName: actorName,
      assignedTo,
      assignedToName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const batch = db.batch();
  batch.set(feeFollowUpsCollection().doc(followUpId), followUpRecord);

  const commEventType =
    input.contactMethod === "whatsapp"
      ? "whatsapp_recorded"
      : input.contactMethod === "phone_call"
        ? "call_recorded"
        : "note_added";

  const commActivityId = generateId("FFA");
  batch.set(feeFollowUpActivitiesCollection().doc(commActivityId), {
    id: commActivityId,
    instituteId: institute.id,
    studentId: student.id,
    eventType: commEventType,
    title: `${CALL_OUTCOME_LABELS[input.callOutcome]} (${input.contactMethod.replace(/_/g, " ")})`,
    description: input.notes.trim(),
    staffUid: actor.uid,
    staffName: actorName,
    relatedFollowUpId: followUpId,
    relatedPromiseId: promiseId,
    createdAt: nowIso,
  });

  if (promiseRecord && promiseId) {
    batch.set(feePaymentPromisesCollection().doc(promiseId), promiseRecord);
    const prActId = generateId("FFA");
    batch.set(feeFollowUpActivitiesCollection().doc(prActId), {
      id: prActId,
      instituteId: institute.id,
      studentId: student.id,
      eventType: "promise_created",
      title: `Payment promise created: ₹${(promisedAmountPaise / 100).toFixed(2)}`,
      description: `Scheduled for ${promiseRecord.promiseDate}${promiseRecord.notes ? ` · ${promiseRecord.notes}` : ""}`,
      staffUid: actor.uid,
      staffName: actorName,
      updatedValue: {
        promisedAmountPaise,
        promiseDate: promiseRecord.promiseDate,
      },
      relatedFollowUpId: followUpId,
      relatedPromiseId: promiseId,
      createdAt: nowIso,
    });

    if (followUpRecord.reminderEnabled) {
      const remId = generateId("FFR");
      const key = `${institute.id}_promise_due_${promiseId}_${promiseRecord.promiseDate}`;
      batch.set(feeFollowUpRemindersCollection().doc(remId), {
        id: remId,
        instituteId: institute.id,
        studentId: student.id,
        studentName: student.fullName,
        studentCode: student.studentCode,
        followUpId,
        promiseId,
        reminderType: "promise_due_today",
        scheduledDate: promiseRecord.promiseDate,
        scheduledTime: input.reminderTime || "09:30",
        priority: input.reminderPriority ?? "high",
        assignedTo,
        status: "pending",
        retryCount: 0,
        idempotencyKey: key,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      if (input.remindBeforePromiseDays && input.remindBeforePromiseDays > 0) {
        const beforeDate = addDaysToIsoDate(
          promiseRecord.promiseDate,
          -input.remindBeforePromiseDays
        );
        if (beforeDate >= todayIso) {
          const preRemId = generateId("FFR");
          batch.set(feeFollowUpRemindersCollection().doc(preRemId), {
            id: preRemId,
            instituteId: institute.id,
            studentId: student.id,
            studentName: student.fullName,
            studentCode: student.studentCode,
            followUpId,
            promiseId,
            reminderType: "upcoming_promise",
            scheduledDate: beforeDate,
            scheduledTime: input.reminderTime || "09:30",
            priority: "normal",
            assignedTo,
            status: "pending",
            retryCount: 0,
            idempotencyKey: `${institute.id}_upcoming_${promiseId}_${beforeDate}`,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }
    }
  }

  if (input.nextFollowUpDate && (input.reminderEnabled ?? true)) {
    const remId = generateId("FFR");
    batch.set(feeFollowUpRemindersCollection().doc(remId), {
      id: remId,
      instituteId: institute.id,
      studentId: student.id,
      studentName: student.fullName,
      studentCode: student.studentCode,
      followUpId,
      promiseId,
      reminderType: "followup_due_today",
      scheduledDate: input.nextFollowUpDate,
      scheduledTime: input.reminderTime || "10:00",
      priority: input.reminderPriority ?? "normal",
      assignedTo,
      status: "pending",
      retryCount: 0,
      idempotencyKey: `${institute.id}_followup_${followUpId}_${input.nextFollowUpDate}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Notify assigned staff if assigned to someone else
  if (assignedTo !== actor.uid) {
    const ntfId = generateId("NTF");
    batch.set(notificationsCol().doc(ntfId), {
      id: ntfId,
      instituteId: institute.id,
      recipientUid: assignedTo,
      audience: "institute",
      type: "followup_assigned",
      title: `Follow-up Assigned: ${student.fullName}`,
      message: `${actorName} assigned a fee follow-up for ${student.fullName} (${student.studentCode}).`,
      relatedResourceId: student.id,
      href: `/institute/fees/follow-ups?studentId=${encodeURIComponent(student.id)}`,
      read: false,
      readAt: null,
      createdAt: nowIso,
    });
  }

  await batch.commit();

  await recordAuditLog({
    action: "FEE_FOLLOWUP_CREATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: student.id,
    metadata: {
      followUpId,
      promiseId,
      outcome: input.callOutcome,
      promisedAmountPaise,
    },
  });

  return { followUp: followUpRecord, promise: promiseRecord };
}

export async function updateFollowUpTask(
  actor: SessionUser,
  followUpId: string,
  input: UpdateFollowUpTaskInput
) {
  const perm =
    input.action === "resolve" || input.action === "complete"
      ? "fee_followups:resolve"
      : input.action === "reassign"
        ? "fee_followups:assign"
        : "fee_followups:update";
  requireFollowUpPermission(actor, perm, "fees:write");

  const institute = await resolveAuthorizedInstitute(actor);
  const ref = feeFollowUpsCollection().doc(followUpId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "FOLLOWUP_NOT_FOUND", "Follow-up record not found.");
  }

  const nowIso = new Date().toISOString();
  const staffMap = await resolveStaffNameMap(institute.id);
  const actorName = staffMap.get(actor.uid) || actor.email || "Admin";
  const db = getAdminFirestore();
  const batch = db.batch();

  const patch: Partial<FeeFollowUpRecord> = { updatedAt: nowIso };
  let eventType: FeeFollowUpActivityRecord["eventType"] = "followup_completed";
  let title = "Follow-up updated";

  if (input.action === "complete" || input.action === "resolve") {
    patch.status = "completed";
    patch.resolvedAt = nowIso;
    patch.resolvedBy = actor.uid;
    patch.resolutionNote = input.note || null;
    eventType = input.action === "resolve" ? "followup_resolved" : "followup_completed";
    title = input.action === "resolve" ? "Follow-up resolved" : "Follow-up completed";
  } else if (input.action === "cancel") {
    patch.status = "cancelled";
    patch.resolutionNote = input.note || null;
    title = "Follow-up cancelled";
  } else if (input.action === "reopen") {
    patch.status = "pending";
    patch.resolvedAt = null;
    if (input.nextFollowUpDate) patch.nextFollowUpDate = input.nextFollowUpDate;
    title = "Follow-up reopened";
  } else if (input.action === "reassign" && input.assignedTo) {
    patch.assignedTo = input.assignedTo;
    patch.assignedToName = staffMap.get(input.assignedTo) || "Staff";
    title = `Reassigned to ${patch.assignedToName}`;
  } else if (input.action === "revise") {
    // Immutable revision entry preserving original follow-up record
    const revId = generateId("FFU");
    const rev: FeeFollowUpRecord = {
      ...existing,
      id: revId,
      notes: input.note?.trim() || existing.notes,
      revisionOfId: existing.id,
      createdBy: actor.uid,
      createdByName: actorName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    batch.set(feeFollowUpsCollection().doc(revId), rev);
    eventType = "revision_created";
    title = "Auditable revision recorded";
  }

  if (input.action !== "revise") {
    batch.update(ref, patch);
  }

  // Cancel pending reminders if completed or cancelled
  if (
    input.action === "complete" ||
    input.action === "resolve" ||
    input.action === "cancel"
  ) {
    const remSnap = await feeFollowUpRemindersCollection()
      .where("instituteId", "==", institute.id)
      .where("followUpId", "==", followUpId)
      .get();
    for (const rDoc of remSnap.docs) {
      if (rDoc.data().status === "pending") {
        batch.update(rDoc.ref, {
          status: "cancelled",
          cancelledAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  }

  const actId = generateId("FFA");
  batch.set(feeFollowUpActivitiesCollection().doc(actId), {
    id: actId,
    instituteId: institute.id,
    studentId: existing.studentId,
    eventType,
    title,
    description: input.note?.trim() || `Action: ${input.action}`,
    staffUid: actor.uid,
    staffName: actorName,
    previousValue: { status: existing.status, assignedTo: existing.assignedTo },
    updatedValue: patch as Record<string, unknown>,
    relatedFollowUpId: followUpId,
    createdAt: nowIso,
  });

  await batch.commit();
  return { id: followUpId, updated: true };
}

export async function updatePaymentPromise(
  actor: SessionUser,
  promiseId: string,
  input: UpdatePromiseInput
) {
  requireFollowUpPermission(actor, "fee_followups:update", "fees:write");
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = feePaymentPromisesCollection().doc(promiseId);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "PROMISE_NOT_FOUND", "Payment promise not found.");
  }
  if (existing.status === "fulfilled" || existing.status === "cancelled") {
    throw new AuthError(
      400,
      "INVALID_PROMISE_STATE",
      `Cannot modify a ${existing.status} payment promise.`
    );
  }

  const db = getAdminFirestore();
  const batch = db.batch();
  const nowIso = new Date().toISOString();
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);
  const staffMap = await resolveStaffNameMap(institute.id);
  const actorName = staffMap.get(actor.uid) || actor.email || "Admin";

  // Cancel obsolete pending reminders for the old promise
  const remSnap = await feeFollowUpRemindersCollection()
    .where("instituteId", "==", institute.id)
    .where("promiseId", "==", promiseId)
    .get();
  for (const rDoc of remSnap.docs) {
    if (rDoc.data().status === "pending") {
      batch.update(rDoc.ref, {
        status: "cancelled",
        cancelledAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  if (input.action === "cancel") {
    batch.update(ref, {
      status: "cancelled",
      cancellationReason: input.reason.trim(),
      cancelledAt: nowIso,
      updatedAt: nowIso,
    });
    const actId = generateId("FFA");
    batch.set(feeFollowUpActivitiesCollection().doc(actId), {
      id: actId,
      instituteId: institute.id,
      studentId: existing.studentId,
      eventType: "promise_cancelled",
      title: `Payment promise cancelled (₹${(existing.promisedAmountPaise / 100).toFixed(2)})`,
      description: input.reason.trim(),
      staffUid: actor.uid,
      staffName: actorName,
      previousValue: { status: existing.status, promiseDate: existing.promiseDate },
      updatedValue: { status: "cancelled", cancellationReason: input.reason.trim() },
      relatedPromiseId: promiseId,
      createdAt: nowIso,
    });
    await batch.commit();
    return { id: promiseId, status: "cancelled" as const };
  }

  // Reschedule: preserve original promise and create linked new promise record
  const newPromiseId = generateId("FPR");
  const remainingFromOld = Math.max(
    0,
    existing.promisedAmountPaise - existing.fulfilledAmountPaise
  );
  const nextAmountPaise = input.newAmountRupees
    ? Math.round(input.newAmountRupees * 100)
    : remainingFromOld;

  const newPromise: FeePaymentPromiseRecord = {
    ...existing,
    id: newPromiseId,
    promisedAmountPaise: nextAmountPaise,
    fulfilledAmountPaise: 0,
    outstandingAmountPaise: nextAmountPaise,
    promiseDate: input.newPromiseDate,
    status: input.newPromiseDate === todayIso ? "due_today" : "active",
    rescheduledFromId: existing.id,
    rescheduledToId: null,
    rescheduleReason: input.reason.trim(),
    missedAt: null,
    fulfilledAt: null,
    createdBy: actor.uid,
    createdByName: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  batch.update(ref, {
    status: "rescheduled",
    rescheduledToId: newPromiseId,
    rescheduleReason: input.reason.trim(),
    updatedAt: nowIso,
  });
  batch.set(feePaymentPromisesCollection().doc(newPromiseId), newPromise);

  // Schedule reminder for rescheduled promise
  const remId = generateId("FFR");
  batch.set(feeFollowUpRemindersCollection().doc(remId), {
    id: remId,
    instituteId: institute.id,
    studentId: existing.studentId,
    studentName: existing.studentName,
    studentCode: existing.studentCode,
    followUpId: existing.followUpId ?? null,
    promiseId: newPromiseId,
    reminderType: "promise_due_today",
    scheduledDate: input.newPromiseDate,
    scheduledTime: "09:30",
    priority: "high",
    assignedTo: existing.assignedTo,
    status: "pending",
    retryCount: 0,
    idempotencyKey: `${institute.id}_promise_due_${newPromiseId}_${input.newPromiseDate}`,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  const actId = generateId("FFA");
  batch.set(feeFollowUpActivitiesCollection().doc(actId), {
    id: actId,
    instituteId: institute.id,
    studentId: existing.studentId,
    eventType: "promise_rescheduled",
    title: `Promise rescheduled to ${input.newPromiseDate}`,
    description: input.reason.trim(),
    staffUid: actor.uid,
    staffName: actorName,
    previousValue: {
      promiseDate: existing.promiseDate,
      promisedAmountPaise: remainingFromOld,
    },
    updatedValue: {
      promiseDate: input.newPromiseDate,
      promisedAmountPaise: nextAmountPaise,
    },
    relatedPromiseId: newPromiseId,
    createdAt: nowIso,
  });

  await batch.commit();
  return { id: newPromiseId, rescheduledFromId: promiseId, promise: newPromise };
}

// ─── FEE COLLECTION / REFUND / REVERSAL HOOKS (IDEMPOTENT) ───────────────────

export async function allocatePaymentToPromises(params: {
  instituteId: string;
  studentId: string;
  paymentId: string;
  receiptNo?: string | null;
  amountPaise: number;
  actorUid: string;
}) {
  const { instituteId, studentId, paymentId, receiptNo, amountPaise, actorUid } = params;
  if (amountPaise <= 0) return { allocatedCount: 0, allocatedPaise: 0 };

  const db = getAdminFirestore();
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);
  const nowIso = new Date().toISOString();

  const [promisesSnap, existingAllocsSnap, staffMap] = await Promise.all([
    feePaymentPromisesCollection()
      .where("instituteId", "==", instituteId)
      .where("studentId", "==", studentId)
      .get(),
    feePromiseAllocationsCollection()
      .where("instituteId", "==", instituteId)
      .where("paymentId", "==", paymentId)
      .get(),
    resolveStaffNameMap(instituteId),
  ]);

  // Idempotency guard: never allocate the same payment twice
  if (!existingAllocsSnap.empty) {
    return { allocatedCount: 0, allocatedPaise: 0 };
  }

  const eligiblePromises = promisesSnap.docs
    .map((d) => d.data())
    .filter((p) => {
      if (p.status === "cancelled" || p.status === "rescheduled") return false;
      return p.promisedAmountPaise - p.fulfilledAmountPaise > 0;
    })
    .sort((a, b) => a.promiseDate.localeCompare(b.promiseDate));

  if (eligiblePromises.length === 0) {
    return { allocatedCount: 0, allocatedPaise: 0 };
  }

  const batch = db.batch();
  const staffName = staffMap.get(actorUid) || "System";
  let remaining = amountPaise;
  let allocatedCount = 0;
  let allocatedPaise = 0;

  for (const promise of eligiblePromises) {
    if (remaining <= 0) break;
    const needed = Math.max(
      0,
      promise.promisedAmountPaise - promise.fulfilledAmountPaise
    );
    const alloc = Math.min(needed, remaining);
    if (alloc <= 0) continue;

    remaining -= alloc;
    allocatedPaise += alloc;
    allocatedCount += 1;

    const nextFulfilled = promise.fulfilledAmountPaise + alloc;
    const nextOutstanding = Math.max(0, promise.promisedAmountPaise - nextFulfilled);
    const nextStatus =
      nextOutstanding <= 0
        ? "fulfilled"
        : promise.promiseDate < todayIso
          ? "missed"
          : "partially_fulfilled";

    const allocId = `${paymentId}_${promise.id}`;
    batch.set(feePromiseAllocationsCollection().doc(allocId), {
      id: allocId,
      instituteId,
      studentId,
      promiseId: promise.id,
      paymentId,
      receiptNo: receiptNo ?? null,
      refundId: null,
      amountPaise: alloc,
      status: "allocated",
      reversedAt: null,
      reversalReason: null,
      createdBy: actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    batch.update(feePaymentPromisesCollection().doc(promise.id), {
      fulfilledAmountPaise: nextFulfilled,
      outstandingAmountPaise: nextOutstanding,
      status: nextStatus,
      ...(nextStatus === "fulfilled" ? { fulfilledAt: nowIso } : {}),
      updatedAt: nowIso,
    });

    const actId = generateId("FFA");
    batch.set(feeFollowUpActivitiesCollection().doc(actId), {
      id: actId,
      instituteId,
      studentId,
      eventType:
        nextStatus === "fulfilled" ? "promise_fulfilled" : "partial_payment_received",
      title:
        nextStatus === "fulfilled"
          ? `Promise fulfilled (₹${(promise.promisedAmountPaise / 100).toFixed(2)})`
          : `Partial payment received (₹${(alloc / 100).toFixed(2)})`,
      description: `Allocated from receipt ${receiptNo || paymentId}. Remaining promise balance: ₹${(nextOutstanding / 100).toFixed(2)}.`,
      staffUid: actorUid,
      staffName,
      previousValue: {
        fulfilledAmountPaise: promise.fulfilledAmountPaise,
        status: promise.status,
      },
      updatedValue: {
        fulfilledAmountPaise: nextFulfilled,
        status: nextStatus,
      },
      relatedPromiseId: promise.id,
      relatedPaymentId: paymentId,
      createdAt: nowIso,
    });

    // Cancel obsolete reminders when promise is fulfilled
    if (nextStatus === "fulfilled") {
      const remSnap = await feeFollowUpRemindersCollection()
        .where("instituteId", "==", instituteId)
        .where("promiseId", "==", promise.id)
        .get();
      for (const rDoc of remSnap.docs) {
        if (rDoc.data().status === "pending") {
          batch.update(rDoc.ref, {
            status: "cancelled",
            cancelledAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }
    }
  }

  if (allocatedCount > 0) {
    await batch.commit();
  }
  return { allocatedCount, allocatedPaise };
}

export async function reversePromiseAllocationsForPayment(params: {
  instituteId: string;
  studentId: string;
  paymentId: string;
  refundOrReversalId: string;
  amountPaise?: number;
  reason: string;
  actorUid: string;
  kind: "refund" | "reversal";
}) {
  const {
    instituteId,
    studentId,
    paymentId,
    refundOrReversalId,
    reason,
    actorUid,
    kind,
  } = params;
  const db = getAdminFirestore();
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);
  const nowIso = new Date().toISOString();

  const [allocsSnap, staffMap] = await Promise.all([
    feePromiseAllocationsCollection()
      .where("instituteId", "==", instituteId)
      .where("paymentId", "==", paymentId)
      .get(),
    resolveStaffNameMap(instituteId),
  ]);

  const activeAllocs = allocsSnap.docs
    .map((d) => d.data())
    .filter((a) => a.status === "allocated");
  if (activeAllocs.length === 0) return { reversedCount: 0 };

  const batch = db.batch();
  const staffName = staffMap.get(actorUid) || "System";
  let budget = params.amountPaise ?? Number.MAX_SAFE_INTEGER;
  let reversedCount = 0;

  for (const alloc of activeAllocs) {
    if (budget <= 0) break;
    const promiseRef = feePaymentPromisesCollection().doc(alloc.promiseId);
    const promiseSnap = await promiseRef.get();
    const promise = promiseSnap.data();
    if (!promiseSnap.exists || !promise) continue;

    const revAmount = Math.min(alloc.amountPaise, budget);
    budget -= revAmount;

    const nextFulfilled = Math.max(0, promise.fulfilledAmountPaise - revAmount);
    const nextOutstanding = Math.max(0, promise.promisedAmountPaise - nextFulfilled);
    const nextStatus =
      promise.status === "cancelled" || promise.status === "rescheduled"
        ? promise.status
        : nextOutstanding <= 0
          ? "fulfilled"
          : promise.promiseDate < todayIso
            ? "missed"
            : nextFulfilled > 0
              ? "partially_fulfilled"
              : promise.promiseDate === todayIso
                ? "due_today"
                : "active";

    batch.update(feePromiseAllocationsCollection().doc(alloc.id), {
      status: "reversed",
      refundId: refundOrReversalId,
      reversedAt: nowIso,
      reversalReason: reason,
      updatedAt: nowIso,
    });

    batch.update(promiseRef, {
      fulfilledAmountPaise: nextFulfilled,
      outstandingAmountPaise: nextOutstanding,
      status: nextStatus,
      ...(nextStatus !== "fulfilled" ? { fulfilledAt: null } : {}),
      updatedAt: nowIso,
    });

    const actId = generateId("FFA");
    batch.set(feeFollowUpActivitiesCollection().doc(actId), {
      id: actId,
      instituteId,
      studentId,
      eventType: "fee_refund_processed",
      title: `${kind === "refund" ? "Fee refund" : "Payment reversal"} updated promise`,
      description: `Reversed ₹${(revAmount / 100).toFixed(2)} allocation (${refundOrReversalId}). Reason: ${reason}`,
      staffUid: actorUid,
      staffName,
      previousValue: {
        fulfilledAmountPaise: promise.fulfilledAmountPaise,
        status: promise.status,
      },
      updatedValue: {
        fulfilledAmountPaise: nextFulfilled,
        status: nextStatus,
      },
      relatedPromiseId: promise.id,
      relatedPaymentId: paymentId,
      relatedRefundId: refundOrReversalId,
      createdAt: nowIso,
    });
    reversedCount += 1;
  }

  if (reversedCount > 0) {
    await batch.commit();
  }
  return { reversedCount };
}

// ─── PERSISTENT REMINDER & NOTIFICATION PROCESSOR ────────────────────────────

export async function runDueFeeFollowUpReminders(targetInstituteId?: string) {
  const todayIso = getTodayIsoInTz(new Date(), DEFAULT_FOLLOWUP_TIMEZONE);
  const nowIso = new Date().toISOString();
  const db = getAdminFirestore();

  const institutes = targetInstituteId
    ? [await institutesCollection().doc(targetInstituteId).get()].filter((d) => d.exists)
    : (await institutesCollection().where("status", "==", "active").get()).docs;

  let triggeredCount = 0;
  let skippedDuplicates = 0;

  for (const instDoc of institutes) {
    const instituteId = instDoc.id;
    const [promisesSnap, followUpsSnap, deliveriesSnap] = await Promise.all([
      feePaymentPromisesCollection().where("instituteId", "==", instituteId).get(),
      feeFollowUpsCollection().where("instituteId", "==", instituteId).get(),
      feeFollowUpNotificationDeliveriesCollection()
        .where("instituteId", "==", instituteId)
        .get(),
    ]);

    const sentKeys = new Set(deliveriesSnap.docs.map((d) => d.data().idempotencyKey));
    const batch = db.batch();
    let ops = 0;

    const pushInAppNotification = (params: {
      studentId: string;
      recipientUid: string;
      eventType: string;
      title: string;
      message: string;
      idempotencyKey: string;
    }) => {
      if (sentKeys.has(params.idempotencyKey)) {
        skippedDuplicates += 1;
        return;
      }
      sentKeys.add(params.idempotencyKey);
      const href = `/institute/fees/follow-ups?studentId=${encodeURIComponent(params.studentId)}`;
      const delId = generateId("FND");
      const delivery: NotificationDeliveryRecord = {
        id: delId,
        instituteId,
        studentId: params.studentId,
        recipientUid: params.recipientUid,
        channel: "in_app",
        eventType: params.eventType,
        title: params.title,
        message: params.message,
        href,
        status: "sent",
        read: false,
        readAt: null,
        error: null,
        idempotencyKey: params.idempotencyKey,
        createdAt: nowIso,
      };
      batch.set(feeFollowUpNotificationDeliveriesCollection().doc(delId), delivery);

      const ntfId = generateId("NTF");
      batch.set(notificationsCol().doc(ntfId), {
        id: ntfId,
        instituteId,
        recipientUid: params.recipientUid,
        audience: "institute",
        type: params.eventType,
        title: params.title,
        message: params.message,
        relatedResourceId: params.studentId,
        href,
        read: false,
        readAt: null,
        createdAt: nowIso,
      });
      triggeredCount += 1;
      ops += 2;
    };

    for (const pDoc of promisesSnap.docs) {
      if (ops >= 380) break;
      const p = pDoc.data();
      const eff = computeEffectivePromiseStatus(p, todayIso);
      const remPaise = Math.max(0, p.promisedAmountPaise - p.fulfilledAmountPaise);
      if (remPaise <= 0) continue;

      if (eff === "due_today") {
        pushInAppNotification({
          studentId: p.studentId,
          recipientUid: p.assignedTo,
          eventType: "promise_due_today",
          title: "Payment Promise Today",
          message: `Payment Promise Today: ${p.studentName} has committed to paying ₹${(remPaise / 100).toFixed(0)} today. View student follow-up details.`,
          idempotencyKey: `${instituteId}_promise_due_today_${p.id}_${todayIso}`,
        });
      } else if (eff === "missed") {
        pushInAppNotification({
          studentId: p.studentId,
          recipientUid: p.assignedTo,
          eventType: "missed_promise",
          title: "Missed Payment Promise",
          message: `${p.studentName} missed a payment commitment of ₹${(remPaise / 100).toFixed(0)} scheduled for ${p.promiseDate}.`,
          idempotencyKey: `${instituteId}_missed_promise_${p.id}_${todayIso}`,
        });
      }
    }

    for (const fDoc of followUpsSnap.docs) {
      if (ops >= 380) break;
      const f = fDoc.data();
      if (!f.reminderEnabled) continue;
      const eff = computeEffectiveFollowUpStatus(f, todayIso);
      if (eff === "due_today") {
        pushInAppNotification({
          studentId: f.studentId,
          recipientUid: f.assignedTo,
          eventType: "followup_due_today",
          title: "Follow-up Scheduled Today",
          message: `Follow-up due today for ${f.studentName} (${f.studentCode}).`,
          idempotencyKey: `${instituteId}_followup_due_today_${f.id}_${todayIso}`,
        });
      } else if (eff === "overdue") {
        pushInAppNotification({
          studentId: f.studentId,
          recipientUid: f.assignedTo,
          eventType: "overdue_followup",
          title: "Overdue Follow-up Task",
          message: `Follow-up for ${f.studentName} (${f.studentCode}) was due on ${f.nextFollowUpDate}.`,
          idempotencyKey: `${instituteId}_overdue_followup_${f.id}_${todayIso}`,
        });
      }
    }

    if (ops > 0) {
      await batch.commit();
    }
  }

  return { triggeredCount, skippedDuplicates, ranAt: nowIso, todayIso };
}

export async function exportFeeFollowUpReportCsv(
  actor: SessionUser,
  params: FeeFollowUpsListParams = {}
): Promise<string> {
  requireFollowUpPermission(actor, "fee_followups:export", "reports:read");
  const data = await getFeeFollowUpsOverview(actor, {
    ...params,
    page: 1,
    pageSize: 100,
    includeReports: false,
  });

  // Intentionally excludes sensitive personal notes from standard report export
  const headers = [
    "Student ID",
    "Student Name",
    "Course",
    "Batch",
    "Status",
    "Total Course Fee (INR)",
    "Total Paid (INR)",
    "Remaining Fee (INR)",
    "Overdue Fee (INR)",
    "Active Promised (INR)",
    "Latest Outcome",
    "Next Follow-up Date",
    "Promise Date",
    "Follow-up Status",
    "Promise Status",
    "Assigned Staff",
  ];

  const lines = [headers.map(formatCsvCell).join(",")];
  for (const r of data.rows) {
    lines.push(
      [
        r.studentCode,
        r.fullName,
        r.courseName,
        r.batchName,
        r.studentStatus,
        (r.totalCourseFeePaise / 100).toFixed(2),
        (r.totalPaidPaise / 100).toFixed(2),
        (r.remainingFeePaise / 100).toFixed(2),
        (r.overdueFeePaise / 100).toFixed(2),
        (r.activePromisedPaise / 100).toFixed(2),
        r.latestOutcome ? CALL_OUTCOME_LABELS[r.latestOutcome] : "",
        r.nextFollowUpDate || "",
        r.nextPromiseDate || "",
        r.followUpStatus,
        r.promiseStatus || "",
        r.assignedToName || "",
      ]
        .map(formatCsvCell)
        .join(",")
    );
  }
  return lines.join("\n");
}
