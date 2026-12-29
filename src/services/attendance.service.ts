import "server-only";
import type { CollectionReference, DocumentReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection, usersCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import {
  buildAttendanceDocId,
  calculateConsecutiveAbsences,
  diffDays,
  getBatchAttendanceStatus,
  getCurrentMonthIst,
  getDaysInMonth,
  getHolidayForDate,
  getTodayIst,
  isStudentEligibleForAttendance,
  isValidDateString,
  isValidMonthString,
  isWeeklyOff,
  normalizeAttendanceSettings,
  summarizeAttendanceRecords,
} from "@/lib/attendance/helpers";
import { recordAuditLog } from "./audit.service";
import type { SessionUser } from "@/types/auth";
import type {
  AttendanceAuditRecord,
  AttendanceFollowUpContactStatus,
  AttendanceFollowUpRecord,
  AttendanceRecord,
  AttendanceSessionStatus,
  AttendanceSettingsRecord,
  AttendanceStatus,
  BatchRecord,
} from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

function attendanceCol() {
  return getAdminFirestore().collection(
    "attendance_records"
  ) as CollectionReference<AttendanceRecord>;
}

function settingsCol() {
  return getAdminFirestore().collection(
    "attendance_settings"
  ) as CollectionReference<AttendanceSettingsRecord>;
}

function auditCol() {
  return getAdminFirestore().collection(
    "attendance_audit_logs"
  ) as CollectionReference<AttendanceAuditRecord>;
}

function followUpsCol() {
  return getAdminFirestore().collection(
    "attendance_followups"
  ) as CollectionReference<AttendanceFollowUpRecord>;
}

function batchesCol() {
  return getAdminFirestore().collection("batches") as CollectionReference<BatchRecord>;
}

// Short tenant-aware in-memory cache for institute attendance settings (invalidated on write)
const settingsCache = new Map<
  string,
  { value: AttendanceSettingsRecord; expiresAt: number }
>();
const SETTINGS_TTL_MS = 60_000;

async function getTeacherAllowedBatchIds(
  actor: SessionUser
): Promise<Set<string> | null> {
  if (actor.role !== "staff") return null;
  const userSnap = await usersCollection().doc(actor.uid).get();
  const data = userSnap.data() as { assignedBatchIds?: string[] } | undefined;
  const ids = data?.assignedBatchIds;
  if (Array.isArray(ids) && ids.length > 0) {
    return new Set(ids);
  }
  return null;
}

export async function getAttendanceSettings(
  actor: SessionUser,
  instituteIdOverride?: string
): Promise<AttendanceSettingsRecord> {
  if (
    !hasStaffPermission(actor, "attendance:read") &&
    !hasStaffPermission(actor, "settings:write")
  ) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const instituteId = instituteIdOverride ?? (await resolveAuthorizedInstitute(actor)).id;
  const cached = settingsCache.get(instituteId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const snap = await settingsCol().doc(instituteId).get();
  const normalized = normalizeAttendanceSettings(
    instituteId,
    snap.exists ? snap.data() : null
  );
  settingsCache.set(instituteId, {
    value: normalized,
    expiresAt: Date.now() + SETTINGS_TTL_MS,
  });
  return normalized;
}

export async function getAttendanceSettingsByInstituteId(
  instituteId: string
): Promise<AttendanceSettingsRecord> {
  const cached = settingsCache.get(instituteId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const snap = await settingsCol().doc(instituteId).get();
  const normalized = normalizeAttendanceSettings(
    instituteId,
    snap.exists ? snap.data() : null
  );
  settingsCache.set(instituteId, {
    value: normalized,
    expiresAt: Date.now() + SETTINGS_TTL_MS,
  });
  return normalized;
}

export async function saveAttendanceSettings(
  actor: SessionUser,
  input: Omit<AttendanceSettingsRecord, "instituteId" | "updatedAt" | "updatedByUid">
): Promise<AttendanceSettingsRecord> {
  if (
    actor.role !== "institute_admin" &&
    actor.role !== "super_admin" &&
    !hasStaffPermission(actor, "settings:write")
  ) {
    throw new AuthError(
      403,
      "FORBIDDEN",
      "Only administrators or staff with settings:write can update attendance settings."
    );
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const now = new Date().toISOString();
  const record: AttendanceSettingsRecord = {
    ...normalizeAttendanceSettings(institute.id, input),
    instituteId: institute.id,
    updatedAt: now,
    updatedByUid: actor.uid,
  };
  await settingsCol().doc(institute.id).set(record);
  settingsCache.set(institute.id, {
    value: record,
    expiresAt: Date.now() + SETTINGS_TTL_MS,
  });
  await recordAuditLog({
    action: "INSTITUTE_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: institute.id,
    resourceType: "attendance_settings",
    metadata: {
      minRequiredPercentage: record.minRequiredPercentage,
      enableLateStatus: record.enableLateStatus,
      allowPastDateEditing: record.allowPastDateEditing,
      pastDateEditWindowDays: record.pastDateEditWindowDays,
      requireCorrectionReason: record.requireCorrectionReason,
      customHolidayCount: record.customHolidays.length,
    },
  });
  return record;
}

/**
 * Optimized list query — NEVER fetches the whole attendance_records collection.
 * Always scopes by instituteId + (date | month range | studentId | batchId).
 */
export async function listAttendanceRecords(
  actor: SessionUser,
  filter?: {
    date?: string | undefined;
    batchId?: string | undefined;
    month?: string | undefined;
    studentId?: string | undefined;
    startDate?: string | undefined;
    endDate?: string | undefined;
  }
): Promise<AttendanceRecord[]> {
  if (!hasStaffPermission(actor, "attendance:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const allowedBatches = await getTeacherAllowedBatchIds(actor);

  if (filter?.batchId && allowedBatches && !allowedBatches.has(filter.batchId)) {
    throw new AuthError(403, "FORBIDDEN", "You do not have access to this batch.");
  }

  let query = attendanceCol().where("instituteId", "==", institute.id);

  if (filter?.studentId) {
    query = query.where("studentId", "==", filter.studentId);
  }
  if (filter?.batchId) {
    query = query.where("batchId", "==", filter.batchId);
  }

  if (filter?.date && isValidDateString(filter.date)) {
    query = query.where("date", "==", filter.date);
  } else if (filter?.month && isValidMonthString(filter.month)) {
    query = query
      .where("date", ">=", `${filter.month}-01`)
      .where("date", "<=", `${filter.month}-31`);
  } else if (
    filter?.startDate &&
    isValidDateString(filter.startDate) &&
    filter?.endDate &&
    isValidDateString(filter.endDate)
  ) {
    query = query
      .where("date", ">=", filter.startDate)
      .where("date", "<=", filter.endDate);
  } else if (!filter?.studentId) {
    // Default safely to today only (never dump entire collection)
    const today = getTodayIst();
    query = query.where("date", "==", today);
  }

  const snap = await query.get();
  let items = snap.docs.map((d) => d.data());
  if (allowedBatches) {
    items = items.filter((r) => allowedBatches.has(r.batchId));
  }
  return items.sort((a, b) => b.date.localeCompare(a.date));
}

export async function markBatchAttendance(
  actor: SessionUser,
  input: {
    batchId: string;
    batchName: string;
    date: string;
    correctionReason?: string | undefined;
    entries: {
      studentId: string;
      status: AttendanceStatus;
      remarks?: string | null | undefined;
    }[];
  }
): Promise<{
  savedCount: number;
  updatedCount: number;
  unchangedCount: number;
  records: AttendanceRecord[];
}> {
  if (!hasStaffPermission(actor, "attendance:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:write permission.");
  }
  if (!isValidDateString(input.date)) {
    throw new AuthError(400, "INVALID_DATE", "Date must be in YYYY-MM-DD format.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const [settings, allowedBatches] = await Promise.all([
    getAttendanceSettings(actor, institute.id),
    getTeacherAllowedBatchIds(actor),
  ]);

  if (allowedBatches && !allowedBatches.has(input.batchId)) {
    throw new AuthError(
      403,
      "FORBIDDEN",
      "You are not assigned to mark attendance for this batch."
    );
  }

  const today = getTodayIst();
  if (input.date > today) {
    throw new AuthError(
      400,
      "FUTURE_DATE_NOT_ALLOWED",
      "Cannot mark attendance for a future date."
    );
  }

  if (input.date < today) {
    if (!settings.allowPastDateEditing) {
      throw new AuthError(
        403,
        "PAST_EDIT_DISABLED",
        "Past-date attendance editing is disabled in Attendance Settings."
      );
    }
    const ageDays = diffDays(input.date, today);
    if (
      settings.pastDateEditWindowDays > 0 &&
      ageDays > settings.pastDateEditWindowDays
    ) {
      throw new AuthError(
        403,
        "PAST_EDIT_WINDOW_EXCEEDED",
        `Past-date attendance can only be edited within ${settings.pastDateEditWindowDays} day(s).`
      );
    }
  }

  // Reject late status if disabled in institute settings
  if (!settings.enableLateStatus && input.entries.some((e) => e.status === "late")) {
    throw new AuthError(
      400,
      "LATE_STATUS_DISABLED",
      "Late attendance status is disabled in Attendance Settings."
    );
  }

  const db = getAdminFirestore();
  let resolvedBatchName = input.batchName;
  let resolvedCourseId: string | null = null;
  let resolvedCourseName: string | null = null;
  if (input.batchId !== "general") {
    const batchSnap = await batchesCol().doc(input.batchId).get();
    const batchData = batchSnap.data();
    if (!batchSnap.exists || !batchData || batchData.instituteId !== institute.id) {
      throw new AuthError(404, "BATCH_NOT_FOUND", "Selected batch not found.");
    }
    resolvedBatchName = batchData.name;
    resolvedCourseId = batchData.courseId ?? null;
    resolvedCourseName = batchData.courseName ?? null;
  }

  // Deduplicate entries by studentId (last write wins)
  const dedupedMap = new Map<
    string,
    { studentId: string; status: AttendanceStatus; remarks: string | null }
  >();
  for (const entry of input.entries) {
    dedupedMap.set(entry.studentId, {
      studentId: entry.studentId,
      status: entry.status,
      remarks: entry.remarks?.trim() || null,
    });
  }
  const entries = [...dedupedMap.values()];
  if (entries.length === 0) {
    return { savedCount: 0, updatedCount: 0, unchangedCount: 0, records: [] };
  }

  // Bulk read all student docs & existing attendance docs in minimal round-trips (no N+1!)
  const studentRefs = entries.map((e) => studentsCollection().doc(e.studentId));
  const attendanceRefs = entries.map((e) =>
    attendanceCol().doc(
      buildAttendanceDocId(institute.id, input.batchId, e.studentId, input.date)
    )
  );
  const [studentSnaps, existingSnaps] = await Promise.all([
    db.getAll(...(studentRefs as DocumentReference[])),
    db.getAll(...(attendanceRefs as DocumentReference[])),
  ]);

  const now = new Date().toISOString();
  const actorName = actor.email || actor.uid;
  const correctionReason = input.correctionReason?.trim() || null;

  let savedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  const savedRecords: AttendanceRecord[] = [];
  const auditEntries: AttendanceAuditRecord[] = [];
  const pendingWrites: Array<
    | { type: "set"; ref: DocumentReference<AttendanceRecord>; data: AttendanceRecord }
    | {
        type: "update";
        ref: DocumentReference<AttendanceRecord>;
        data: Partial<AttendanceRecord>;
        merged: AttendanceRecord;
      }
  > = [];

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const studentSnap = studentSnaps[i]!;
    const existingSnap = existingSnaps[i]!;
    const student = studentSnap.data() as StudentRecord | undefined;

    if (
      !studentSnap.exists ||
      !student ||
      student.instituteId !== institute.id ||
      student.status === "deleted"
    ) {
      throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found in institute.");
    }
    if (student.studentType === "certificate_only") {
      throw new AuthError(
        400,
        "CERTIFICATE_ONLY_EXCLUDED",
        `${student.fullName} is a Certificate Only student and cannot be marked in regular attendance.`
      );
    }

    const docId = buildAttendanceDocId(
      institute.id,
      input.batchId,
      student.id,
      input.date
    );
    const ref = attendanceCol().doc(docId);

    if (existingSnap.exists) {
      const existing = existingSnap.data() as AttendanceRecord;
      const existingRemarks = existing.remarks ?? null;
      if (existing.status === entry.status && existingRemarks === entry.remarks) {
        unchangedCount += 1;
        savedRecords.push(existing);
        continue;
      }
      if (
        existing.status !== entry.status &&
        settings.requireCorrectionReason &&
        !correctionReason
      ) {
        throw new AuthError(
          400,
          "CORRECTION_REASON_REQUIRED",
          "A correction reason is required when modifying existing attendance."
        );
      }
      const patch: Partial<AttendanceRecord> = {
        status: entry.status,
        remarks: entry.remarks,
        previousStatus: existing.status,
        correctionReason,
        editedByUid: actor.uid,
        editedByName: actorName,
        updatedAt: now,
      };
      const merged: AttendanceRecord = { ...existing, ...patch };
      pendingWrites.push({ type: "update", ref, data: patch, merged });
      savedRecords.push(merged);
      auditEntries.push({
        id: generateId("AAUD"),
        instituteId: institute.id,
        recordId: docId,
        studentId: student.id,
        studentCode: student.studentCode,
        studentName: student.fullName,
        batchId: input.batchId,
        batchName: resolvedBatchName,
        date: input.date,
        previousStatus: existing.status,
        newStatus: entry.status,
        correctionReason,
        changedByUid: actor.uid,
        changedByName: actorName,
        changedAt: now,
      });
      updatedCount += 1;
    } else {
      const record: AttendanceRecord = {
        id: docId,
        instituteId: institute.id,
        batchId: input.batchId,
        batchName: resolvedBatchName,
        courseId: resolvedCourseId ?? student.courseId ?? null,
        courseName: resolvedCourseName ?? student.courseName ?? null,
        studentId: student.id,
        studentCode: student.studentCode,
        studentName: student.fullName,
        date: input.date,
        status: entry.status,
        remarks: entry.remarks,
        previousStatus: null,
        correctionReason: null,
        markedByUid: actor.uid,
        markedByName: actorName,
        editedByUid: null,
        editedByName: null,
        createdAt: now,
        updatedAt: now,
      };
      pendingWrites.push({ type: "set", ref, data: record });
      savedRecords.push(record);
      auditEntries.push({
        id: generateId("AAUD"),
        instituteId: institute.id,
        recordId: docId,
        studentId: student.id,
        studentCode: student.studentCode,
        studentName: student.fullName,
        batchId: input.batchId,
        batchName: resolvedBatchName,
        date: input.date,
        previousStatus: null,
        newStatus: entry.status,
        correctionReason: null,
        changedByUid: actor.uid,
        changedByName: actorName,
        changedAt: now,
      });
      savedCount += 1;
    }
  }

  // Commit in batched writes (<= 450 operations per Firestore batch)
  const ops: Array<() => void> = [];
  const allOps: Array<{
    kind: "set" | "update" | "audit";
    ref: DocumentReference;
    data: Record<string, unknown>;
  }> = [];
  for (const w of pendingWrites) {
    allOps.push({
      kind: w.type,
      ref: w.ref as DocumentReference,
      data: w.data as Record<string, unknown>,
    });
  }
  for (const a of auditEntries) {
    allOps.push({
      kind: "audit",
      ref: auditCol().doc(a.id) as DocumentReference,
      data: a as unknown as Record<string, unknown>,
    });
  }
  for (let i = 0; i < allOps.length; i += 450) {
    const chunk = allOps.slice(i, i + 450);
    const batch = db.batch();
    for (const op of chunk) {
      if (op.kind === "update") {
        batch.update(op.ref, op.data);
      } else {
        batch.set(op.ref, op.data);
      }
    }
    await batch.commit();
  }
  void ops;

  if (savedCount > 0 || updatedCount > 0) {
    await recordAuditLog({
      action: "INSTITUTE_UPDATED",
      actorUid: actor.uid,
      actorRole: actor.role,
      instituteId: institute.id,
      targetId: input.batchId,
      resourceType: "attendance",
      metadata: {
        attendanceDate: input.date,
        batchName: resolvedBatchName,
        savedCount,
        updatedCount,
        unchangedCount,
        correctionReason,
      },
    });
  }

  return { savedCount, updatedCount, unchangedCount, records: savedRecords };
}

async function fetchInstituteStudentsForAttendance(
  instituteId: string
): Promise<StudentRecord[]> {
  const snap = await studentsCollection()
    .where("instituteId", "==", instituteId)
    .select(
      "fullName",
      "studentCode",
      "courseId",
      "courseName",
      "batchId",
      "batchName",
      "phone",
      "guardianPhone",
      "status",
      "studentType",
      "admissionDate",
      "sessionFromDate",
      "sessionToDate",
      "completionDate",
      "statusEffectiveDate",
      "createdAt",
      "deletedAt"
    )
    .get();
  return snap.docs
    .map((d) => ({ ...(d.data() as StudentRecord), id: d.id }))
    .filter((s) => !s.deletedAt && s.status !== "deleted");
}

async function fetchInstituteBatchesForAttendance(
  instituteId: string,
  allowedBatches: Set<string> | null
): Promise<BatchRecord[]> {
  const snap = await batchesCol().where("instituteId", "==", instituteId).get();
  return snap.docs
    .map((d) => ({ ...(d.data() as BatchRecord), id: d.id }))
    .filter((b) => b.status !== "archived")
    .filter((b) => !allowedBatches || allowedBatches.has(b.id))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface DailyBatchOverviewItem {
  batchId: string;
  batchName: string;
  courseId: string;
  courseName: string;
  timing: string;
  teacherName: string | null;
  eligibleCount: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  lateCount: number;
  unmarkedCount: number;
  completionPercentage: number;
  attendanceStatus: AttendanceSessionStatus;
  holidayName: string | null;
}

export interface DailyAttendanceOverview {
  date: string;
  month: string;
  holidayName: string | null;
  isWeeklyOffDay: boolean;
  summary: {
    totalEligible: number;
    presentToday: number;
    absentToday: number;
    onLeaveToday: number;
    lateToday: number;
    unmarkedToday: number;
    monthlyPercentage: number | null;
  };
  batches: DailyBatchOverviewItem[];
  recordsForDate: AttendanceRecord[];
  drilldown: {
    eligible: Array<{
      id: string;
      fullName: string;
      studentCode: string;
      batchName: string;
      courseName: string;
      status: string;
    }>;
    present: Array<{
      id: string;
      fullName: string;
      studentCode: string;
      batchName: string;
      courseName: string;
      status: string;
    }>;
    absent: Array<{
      id: string;
      fullName: string;
      studentCode: string;
      batchName: string;
      courseName: string;
      status: string;
    }>;
    leave: Array<{
      id: string;
      fullName: string;
      studentCode: string;
      batchName: string;
      courseName: string;
      status: string;
    }>;
    late: Array<{
      id: string;
      fullName: string;
      studentCode: string;
      batchName: string;
      courseName: string;
      status: string;
    }>;
    unmarked: Array<{
      id: string;
      fullName: string;
      studentCode: string;
      batchName: string;
      courseName: string;
      status: string;
    }>;
  };
}

async function fetchAttendanceByDateRange(
  instituteId: string,
  startDate: string,
  endDate: string
): Promise<AttendanceRecord[]> {
  try {
    const snap = await attendanceCol()
      .where("instituteId", "==", instituteId)
      .where("date", ">=", startDate)
      .where("date", "<=", endDate)
      .get();
    return snap.docs.map((d) => d.data());
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    const code = (err as { code?: number | string } | null)?.code;
    if (
      code === 9 ||
      code === "failed-precondition" ||
      msg.includes("requires an index")
    ) {
      const fallback = await attendanceCol()
        .where("instituteId", "==", instituteId)
        .get();
      return fallback.docs
        .map((d) => d.data())
        .filter((r) => r.date >= startDate && r.date <= endDate);
    }
    throw err;
  }
}

export async function getDailyAttendanceOverview(
  actor: SessionUser,
  options: {
    date?: string | undefined;
    courseId?: string | undefined;
    batchId?: string | undefined;
  }
): Promise<DailyAttendanceOverview> {
  if (!hasStaffPermission(actor, "attendance:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const date =
    options.date && isValidDateString(options.date) ? options.date : getTodayIst();
  const month = date.slice(0, 7);
  const allowedBatches = await getTeacherAllowedBatchIds(actor);

  const [settings, allBatches, allStudents, rawMonthRecords] = await Promise.all([
    getAttendanceSettings(actor, institute.id),
    fetchInstituteBatchesForAttendance(institute.id, allowedBatches),
    fetchInstituteStudentsForAttendance(institute.id),
    fetchAttendanceByDateRange(institute.id, `${month}-01`, `${month}-31`),
  ]);

  const holiday = getHolidayForDate(date, settings);
  const batches = allBatches.filter((b) => {
    if (options.courseId && b.courseId !== options.courseId) return false;
    if (options.batchId && b.id !== options.batchId) return false;
    return true;
  });

  const allowedBatchIdSet = new Set(allBatches.map((b) => b.id));
  const selectedBatchIdSet = new Set(batches.map((b) => b.id));

  const monthRecords = rawMonthRecords
    .filter((r) => !allowedBatches || allowedBatches.has(r.batchId))
    .filter((r) => {
      if (options.batchId) return r.batchId === options.batchId;
      if (options.courseId)
        return selectedBatchIdSet.has(r.batchId) || r.courseId === options.courseId;
      return true;
    });

  const recordsForDate = monthRecords.filter((r) => r.date === date);
  const recordByStudentId = new Map<string, AttendanceRecord>();
  for (const r of recordsForDate) {
    recordByStudentId.set(r.studentId, r);
  }

  // Monthly percentage strictly from real records
  const monthSummary = summarizeAttendanceRecords(monthRecords, settings);

  // Per-batch overview
  const batchOverviews: DailyBatchOverviewItem[] = allBatches
    .filter((b) => !options.courseId || b.courseId === options.courseId)
    .map((batch) => {
      const eligible = allStudents.filter((s) =>
        isStudentEligibleForAttendance(s, date, batch)
      );
      let presentCount = 0;
      let absentCount = 0;
      let leaveCount = 0;
      let lateCount = 0;
      let markedCount = 0;
      for (const s of eligible) {
        const rec = recordByStudentId.get(s.id);
        if (!rec) continue;
        markedCount += 1;
        if (rec.status === "present") presentCount += 1;
        else if (rec.status === "absent") absentCount += 1;
        else if (rec.status === "leave") leaveCount += 1;
        else if (rec.status === "late") lateCount += 1;
      }
      const unmarkedCount = Math.max(0, eligible.length - markedCount);
      const weeklyOffDay = isWeeklyOff(date, settings, batch);
      const attendanceStatus = getBatchAttendanceStatus({
        eligibleCount: eligible.length,
        markedCount,
        isHoliday: Boolean(holiday),
        isWeeklyOffDay: weeklyOffDay,
        isCancelled: batch.status === "inactive",
      });
      return {
        batchId: batch.id,
        batchName: batch.name,
        courseId: batch.courseId,
        courseName: batch.courseName,
        timing: batch.timing,
        teacherName: batch.teacherName ?? null,
        eligibleCount: eligible.length,
        presentCount,
        absentCount,
        leaveCount,
        lateCount,
        unmarkedCount,
        completionPercentage:
          eligible.length > 0 ? Math.round((markedCount / eligible.length) * 100) : 0,
        attendanceStatus,
        holidayName: holiday?.name ?? (weeklyOffDay ? "Weekly Off" : null),
      };
    });

  // Eligible students for selected filter scope
  const scopedEligible = allStudents.filter((s) => {
    if (options.batchId) {
      const targetBatch = allBatches.find((b) => b.id === options.batchId);
      return isStudentEligibleForAttendance(s, date, targetBatch);
    }
    if (options.courseId) {
      if (s.courseId !== options.courseId) return false;
      if (allowedBatches && s.batchId && !allowedBatchIdSet.has(s.batchId)) return false;
      return isStudentEligibleForAttendance(s, date);
    }
    if (allowedBatches && s.batchId && !allowedBatchIdSet.has(s.batchId)) return false;
    return isStudentEligibleForAttendance(s, date);
  });

  const toMini = (s: StudentRecord, statusLabel: string) => ({
    id: s.id,
    fullName: s.fullName,
    studentCode: s.studentCode,
    batchName: s.batchName || "General",
    courseName: s.courseName || "—",
    status: statusLabel,
  });

  const drilldown = {
    eligible: [] as DailyAttendanceOverview["drilldown"]["eligible"],
    present: [] as DailyAttendanceOverview["drilldown"]["present"],
    absent: [] as DailyAttendanceOverview["drilldown"]["absent"],
    leave: [] as DailyAttendanceOverview["drilldown"]["leave"],
    late: [] as DailyAttendanceOverview["drilldown"]["late"],
    unmarked: [] as DailyAttendanceOverview["drilldown"]["unmarked"],
  };

  for (const s of scopedEligible) {
    const rec = recordByStudentId.get(s.id);
    drilldown.eligible.push(toMini(s, rec ? rec.status : "not_marked"));
    if (!rec) {
      drilldown.unmarked.push(toMini(s, "not_marked"));
    } else if (rec.status === "present") {
      drilldown.present.push(toMini(s, "present"));
    } else if (rec.status === "absent") {
      drilldown.absent.push(toMini(s, "absent"));
    } else if (rec.status === "leave") {
      drilldown.leave.push(toMini(s, "leave"));
    } else if (rec.status === "late") {
      drilldown.late.push(toMini(s, "late"));
    }
  }

  return {
    date,
    month,
    holidayName: holiday?.name ?? null,
    isWeeklyOffDay: isWeeklyOff(date, settings, null),
    summary: {
      totalEligible: scopedEligible.length,
      presentToday: drilldown.present.length,
      absentToday: drilldown.absent.length,
      onLeaveToday: drilldown.leave.length,
      lateToday: drilldown.late.length,
      unmarkedToday: drilldown.unmarked.length,
      monthlyPercentage: monthSummary.percentage,
    },
    batches: batchOverviews,
    recordsForDate,
    drilldown,
  };
}

export async function getMonthlyAttendanceRegister(
  actor: SessionUser,
  options: {
    month?: string | undefined;
    courseId?: string | undefined;
    batchId?: string | undefined;
    search?: string | undefined;
  }
) {
  if (!hasStaffPermission(actor, "attendance:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const month =
    options.month && isValidMonthString(options.month)
      ? options.month
      : getCurrentMonthIst();
  const allowedBatches = await getTeacherAllowedBatchIds(actor);
  const days = getDaysInMonth(month);
  const lastDay = days[days.length - 1] ?? `${month}-31`;

  const [settings, allBatches, allStudents, monthRecords] = await Promise.all([
    getAttendanceSettings(actor, institute.id),
    fetchInstituteBatchesForAttendance(institute.id, allowedBatches),
    fetchInstituteStudentsForAttendance(institute.id),
    fetchAttendanceByDateRange(institute.id, `${month}-01`, lastDay),
  ]);

  const targetBatch = options.batchId
    ? allBatches.find((b) => b.id === options.batchId)
    : undefined;
  if (options.batchId && allowedBatches && !allowedBatches.has(options.batchId)) {
    throw new AuthError(403, "FORBIDDEN", "You do not have access to this batch.");
  }

  const query = (options.search ?? "").trim().toLowerCase();
  const monthEnd = lastDay;

  const students = allStudents
    .filter((s) => {
      if (s.studentType === "certificate_only") return false;
      if (options.courseId && s.courseId !== options.courseId) return false;
      if (targetBatch && !isStudentEligibleForAttendance(s, monthEnd, targetBatch)) {
        // Still include students who were in this batch & have records this month
        const hasRecInMonth = monthRecords.some(
          (r) => r.studentId === s.id && r.batchId === targetBatch.id
        );
        if (!hasRecInMonth) return false;
      }
      if (!targetBatch) {
        if (allowedBatches && s.batchId && !allowedBatches.has(s.batchId)) return false;
      }
      if (
        query &&
        !s.fullName.toLowerCase().includes(query) &&
        !s.studentCode.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const dayMeta = days.map((d) => {
    const holiday = getHolidayForDate(d, settings);
    const weeklyOff = isWeeklyOff(d, settings, targetBatch ?? null);
    return {
      date: d,
      dayNumber: Number(d.slice(8, 10)),
      holidayName: holiday?.name ?? null,
      isWeeklyOff: weeklyOff,
      isToday: d === getTodayIst(),
    };
  });

  const recordMap = new Map<string, AttendanceRecord>();
  for (const r of monthRecords) {
    if (allowedBatches && !allowedBatches.has(r.batchId)) continue;
    if (targetBatch && r.batchId !== targetBatch.id) continue;
    recordMap.set(`${r.studentId}_${r.date}`, r);
  }

  const rows = students.map((s) => {
    const cells: Record<
      string,
      {
        status: AttendanceStatus;
        remarks: string | null;
        batchId: string;
        batchName: string;
      }
    > = {};
    const list: AttendanceRecord[] = [];
    for (const d of days) {
      const rec = recordMap.get(`${s.id}_${d}`);
      if (rec) {
        cells[d] = {
          status: rec.status,
          remarks: rec.remarks ?? null,
          batchId: rec.batchId,
          batchName: rec.batchName,
        };
        list.push(rec);
      }
    }
    const summary = summarizeAttendanceRecords(list, settings);
    return {
      studentId: s.id,
      studentCode: s.studentCode,
      fullName: s.fullName,
      courseName: s.courseName,
      batchId: s.batchId ?? "general",
      batchName: s.batchName || "General",
      cells,
      totals: summary,
    };
  });

  return {
    month,
    days: dayMeta,
    rows,
    settings,
  };
}

export async function getStudentAttendanceProfile(
  actor: SessionUser,
  studentId: string,
  options?: { month?: string | undefined }
) {
  if (!hasStaffPermission(actor, "attendance:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const [settings, studentSnap, recordsSnap] = await Promise.all([
    getAttendanceSettings(actor, institute.id),
    studentsCollection().doc(studentId).get(),
    attendanceCol()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", studentId)
      .get(),
  ]);

  const student = studentSnap.data() as StudentRecord | undefined;
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  const records = recordsSnap.docs
    .map((d) => d.data())
    .sort((a, b) => b.date.localeCompare(a.date));

  const overall = summarizeAttendanceRecords(records, settings);
  const consecutiveAbsences = calculateConsecutiveAbsences(records);

  // Group by month for trend
  const byMonth = new Map<string, AttendanceRecord[]>();
  for (const r of records) {
    const m = r.date.slice(0, 7);
    const list = byMonth.get(m) ?? [];
    list.push(r);
    byMonth.set(m, list);
  }
  const monthlyTrend = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([month, list]) => ({
      month,
      ...summarizeAttendanceRecords(list, settings),
    }));

  const targetMonth =
    options?.month && isValidMonthString(options.month)
      ? options.month
      : getCurrentMonthIst();
  const monthDays = getDaysInMonth(targetMonth);
  const recByDate = new Map(records.map((r) => [r.date, r]));
  const calendar = monthDays.map((date) => {
    const rec = recByDate.get(date);
    const holiday = getHolidayForDate(date, settings);
    const weeklyOff = isWeeklyOff(date, settings, null);
    return {
      date,
      dayNumber: Number(date.slice(8, 10)),
      status: rec?.status ?? null,
      remarks: rec?.remarks ?? null,
      holidayName: holiday?.name ?? null,
      isWeeklyOff: weeklyOff,
      isToday: date === getTodayIst(),
    };
  });

  // Compute scheduled working days within enrollment period for the selected month
  const today = getTodayIst();
  const startDate =
    student.admissionDate?.slice(0, 10) || student.createdAt?.slice(0, 10) || "";
  const scheduledDaysInMonth = calendar.filter(
    (c) =>
      c.date <= today &&
      (!startDate || c.date >= startDate) &&
      !c.holidayName &&
      !c.isWeeklyOff
  ).length;
  const markedInMonth = calendar.filter((c) => c.status !== null).length;
  const unmarkedInMonth = Math.max(0, scheduledDaysInMonth - markedInMonth);

  return {
    student: {
      id: student.id,
      fullName: student.fullName,
      studentCode: student.studentCode,
      courseName: student.courseName,
      batchId: student.batchId ?? null,
      batchName: student.batchName || "General",
      admissionDate: student.admissionDate || student.createdAt?.slice(0, 10) || "",
      status: student.status,
      phone: student.phone,
      guardianPhone: student.guardianPhone ?? "",
    },
    month: targetMonth,
    overall: {
      ...overall,
      consecutiveAbsences,
      scheduledDaysInMonth,
      unmarkedInMonth,
    },
    calendar,
    monthlyTrend,
    history: records.slice(0, 200),
    settings,
  };
}

export async function getAttendanceAnalytics(
  actor: SessionUser,
  options: {
    startDate?: string | undefined;
    endDate?: string | undefined;
    courseId?: string | undefined;
    batchId?: string | undefined;
  }
) {
  if (!hasStaffPermission(actor, "attendance:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const today = getTodayIst();
  const defaultStart = `${today.slice(0, 7)}-01`;
  const startDate =
    options.startDate && isValidDateString(options.startDate)
      ? options.startDate
      : defaultStart;
  const endDate =
    options.endDate && isValidDateString(options.endDate) ? options.endDate : today;
  const allowedBatches = await getTeacherAllowedBatchIds(actor);

  const [settings, allBatches, allStudents, rawRecords] = await Promise.all([
    getAttendanceSettings(actor, institute.id),
    fetchInstituteBatchesForAttendance(institute.id, allowedBatches),
    fetchInstituteStudentsForAttendance(institute.id),
    fetchAttendanceByDateRange(institute.id, startDate, endDate),
  ]);

  const batchMap = new Map(allBatches.map((b) => [b.id, b]));
  const studentMap = new Map(allStudents.map((s) => [s.id, s]));

  const records = rawRecords
    .filter((r) => !allowedBatches || allowedBatches.has(r.batchId))
    .filter((r) => {
      if (options.batchId && r.batchId !== options.batchId) return false;
      if (options.courseId) {
        const b = batchMap.get(r.batchId);
        const s = studentMap.get(r.studentId);
        if (b?.courseId !== options.courseId && s?.courseId !== options.courseId) {
          return false;
        }
      }
      return true;
    });

  // Daily trend
  const byDate = new Map<string, AttendanceRecord[]>();
  for (const r of records) {
    const arr = byDate.get(r.date) ?? [];
    arr.push(r);
    byDate.set(r.date, arr);
  }
  const dailyTrend = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      ...summarizeAttendanceRecords(list, settings),
    }));

  // Batch comparison
  const byBatch = new Map<string, AttendanceRecord[]>();
  for (const r of records) {
    const arr = byBatch.get(r.batchId) ?? [];
    arr.push(r);
    byBatch.set(r.batchId, arr);
  }
  const batchComparison = allBatches
    .filter((b) => !options.courseId || b.courseId === options.courseId)
    .filter((b) => !options.batchId || b.id === options.batchId)
    .map((b) => ({
      batchId: b.id,
      batchName: b.name,
      courseName: b.courseName,
      ...summarizeAttendanceRecords(byBatch.get(b.id) ?? [], settings),
    }))
    .sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1));

  // Course comparison
  const byCourse = new Map<string, AttendanceRecord[]>();
  for (const r of records) {
    const courseName =
      batchMap.get(r.batchId)?.courseName ||
      studentMap.get(r.studentId)?.courseName ||
      "Other";
    const arr = byCourse.get(courseName) ?? [];
    arr.push(r);
    byCourse.set(courseName, arr);
  }
  const courseComparison = [...byCourse.entries()]
    .map(([courseName, list]) => ({
      courseName,
      ...summarizeAttendanceRecords(list, settings),
    }))
    .sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1));

  // Student-level analytics
  const byStudent = new Map<string, AttendanceRecord[]>();
  for (const r of records) {
    const arr = byStudent.get(r.studentId) ?? [];
    arr.push(r);
    byStudent.set(r.studentId, arr);
  }
  const studentReports = [...byStudent.entries()].map(([studentId, list]) => {
    const stu = studentMap.get(studentId);
    const summary = summarizeAttendanceRecords(list, settings);
    const consecutiveAbsences = calculateConsecutiveAbsences(list);
    return {
      studentId,
      studentCode: stu?.studentCode || list[0]?.studentCode || "",
      fullName: stu?.fullName || list[0]?.studentName || "",
      batchName: stu?.batchName || list[0]?.batchName || "",
      courseName: stu?.courseName || "",
      phone: stu?.phone || "",
      guardianPhone: stu?.guardianPhone || "",
      ...summary,
      consecutiveAbsences,
    };
  });

  const belowThreshold = studentReports
    .filter(
      (s) => s.percentage !== null && s.percentage < settings.lowAttendanceThreshold
    )
    .sort((a, b) => (a.percentage ?? 0) - (b.percentage ?? 0));

  const consecutiveAbsentStudents = studentReports
    .filter((s) => s.consecutiveAbsences >= settings.consecutiveAbsenceThreshold)
    .sort((a, b) => b.consecutiveAbsences - a.consecutiveAbsences);

  const frequentlyAbsent = [...studentReports]
    .filter((s) => s.absent > 0)
    .sort((a, b) => b.absent - a.absent)
    .slice(0, 20);

  return {
    startDate,
    endDate,
    overall: summarizeAttendanceRecords(records, settings),
    dailyTrend,
    batchComparison,
    courseComparison,
    studentReports: studentReports.sort((a, b) => a.fullName.localeCompare(b.fullName)),
    belowThreshold,
    consecutiveAbsentStudents,
    frequentlyAbsent,
    settings,
  };
}

export async function listAttendanceFollowUps(
  actor: SessionUser,
  options?: { status?: "pending" | "resolved" | undefined }
): Promise<AttendanceFollowUpRecord[]> {
  if (!hasStaffPermission(actor, "attendance:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await followUpsCol().where("instituteId", "==", institute.id).get();
  let items = snap.docs.map((d) => d.data());
  if (options?.status) {
    items = items.filter((i) => i.status === options.status);
  }
  return items.sort((a, b) => b.followUpDate.localeCompare(a.followUpDate));
}

export async function createAttendanceFollowUp(
  actor: SessionUser,
  input: {
    studentId: string;
    note: string;
    followUpDate: string;
    contactStatus: AttendanceFollowUpContactStatus;
    status?: "pending" | "resolved" | undefined;
  }
): Promise<AttendanceFollowUpRecord> {
  if (!hasStaffPermission(actor, "attendance:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const studentSnap = await studentsCollection().doc(input.studentId).get();
  const student = studentSnap.data() as StudentRecord | undefined;
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }
  const id = generateId("AFU");
  const now = new Date().toISOString();
  const record: AttendanceFollowUpRecord = {
    id,
    instituteId: institute.id,
    studentId: student.id,
    studentCode: student.studentCode,
    studentName: student.fullName,
    batchId: student.batchId ?? null,
    batchName: student.batchName || "General",
    courseName: student.courseName || "",
    note: input.note.trim(),
    followUpDate: input.followUpDate,
    contactStatus: input.contactStatus,
    status: input.status ?? "pending",
    createdByUid: actor.uid,
    createdByName: actor.email || actor.uid,
    createdAt: now,
    updatedAt: now,
  };
  await followUpsCol().doc(id).set(record);
  return record;
}

export async function updateAttendanceFollowUp(
  actor: SessionUser,
  input: {
    id: string;
    note?: string | undefined;
    followUpDate?: string | undefined;
    contactStatus?: AttendanceFollowUpContactStatus | undefined;
    status?: "pending" | "resolved" | undefined;
  }
): Promise<AttendanceFollowUpRecord> {
  if (!hasStaffPermission(actor, "attendance:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = followUpsCol().doc(input.id);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "NOT_FOUND", "Follow-up record not found.");
  }
  const patch: Partial<AttendanceFollowUpRecord> = {
    updatedAt: new Date().toISOString(),
  };
  if (input.note !== undefined) patch.note = input.note.trim();
  if (input.followUpDate !== undefined) patch.followUpDate = input.followUpDate;
  if (input.contactStatus !== undefined) patch.contactStatus = input.contactStatus;
  if (input.status !== undefined) patch.status = input.status;
  await ref.update(patch);
  return { ...existing, ...patch };
}

export async function listAttendanceAuditLogs(
  actor: SessionUser,
  options?: {
    studentId?: string | undefined;
    batchId?: string | undefined;
    limit?: number;
  }
): Promise<AttendanceAuditRecord[]> {
  if (!hasStaffPermission(actor, "attendance:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing attendance:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  let query = auditCol().where("instituteId", "==", institute.id);
  if (options?.studentId) {
    query = query.where("studentId", "==", options.studentId);
  }
  if (options?.batchId) {
    query = query.where("batchId", "==", options.batchId);
  }
  const snap = await query.get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => b.changedAt.localeCompare(a.changedAt))
    .slice(0, options?.limit ?? 100);
}
