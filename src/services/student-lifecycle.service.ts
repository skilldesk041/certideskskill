import "server-only";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import {
  computeMonthlyDueBreakdown,
  resolveFeeStartMonth,
} from "@/lib/finance/monthly-dues";
import {
  loginMappingsCollection,
  studentsCollection,
  usersCollection,
} from "@/lib/firebase/firestore";
import { AuthError } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { generateId } from "@/lib/utils/ids";
import {
  computeFeeWaiverImpact,
  isStudentEligibleForReactivation,
  isStudentOccupyingSeat,
  normalizeStudentTags,
} from "@/lib/students/lifecycle";
import { recordAuditLog } from "./audit.service";
import { getCertificateEligibilitySettings } from "./certificate-eligibility.service";
import { getInstituteStudentById } from "./student.service";
import type { SessionUser } from "@/types/auth";
import type { StudentRecord, StudentType } from "@/types/domain";
import type { StudentFeePlanRecord } from "@/types/academic";
import type { BatchRecord } from "@/types/academic";

export interface StudentEnrollmentHistoryRecord {
  id: string;
  instituteId: string;
  studentId: string;
  type:
    | "admission"
    | "batch_transfer"
    | "course_transfer"
    | "duration_extension"
    | "student_type_change"
    | "reenrollment";
  previousCourseId?: string | null;
  previousCourseName?: string | null;
  newCourseId?: string | null;
  newCourseName?: string | null;
  previousBatchId?: string | null;
  previousBatchName?: string | null;
  newBatchId?: string | null;
  newBatchName?: string | null;
  previousEndDate?: string | null;
  newEndDate?: string | null;
  financialImpactPaise?: number;
  effectiveDate: string;
  reason: string;
  actorUid: string;
  actorName: string;
  createdAt: string;
}

export interface StudentDocumentRecord {
  id: string;
  instituteId: string;
  title: string;
  category: "id_proof" | "photo" | "marksheet" | "certificate" | "receipt" | "other";
  url: string;
  notes?: string | null;
  uploadedByUid: string;
  uploadedByName: string;
  uploadedAt: string;
}

async function recalculateBatchCount(instituteId: string, batchId: string, now: string) {
  const db = getAdminFirestore();
  const snap = await studentsCollection()
    .where("instituteId", "==", instituteId)
    .where("batchId", "==", batchId)
    .get();
  let occupied = 0;
  for (const doc of snap.docs) {
    const s = doc.data();
    if (isStudentOccupyingSeat(s.status, s.seatRetained)) {
      occupied += 1;
    }
  }
  await db.collection("batches").doc(batchId).update({
    enrolledCount: occupied,
    updatedAt: now,
  });
}

export interface StudentTypeChangePreview {
  currentPendingPaise: number;
  newPendingPaise: number;
  preservedPaidPaise: number;
  version: string;
}

export async function changeStudentType(
  actor: SessionUser,
  studentId: string,
  input: {
    studentType: StudentType;
    reason?: string;
    certificateFeePaise?: number;
    preview?: boolean;
    confirmationVersion?: string;
  }
): Promise<{ student?: StudentRecord; preview?: StudentTypeChangePreview }> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const authorized = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const historyId = generateId("SEH");

  const result = await db.runTransaction(async (tx) => {
    const ref = studentsCollection().doc(studentId);
    const student = (await tx.get(ref)).data();
    if (
      !student ||
      student.instituteId !== authorized.instituteId ||
      student.status === "deleted"
    ) {
      throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
    }
    const previousType = student.studentType ?? "regular";
    if (previousType === input.studentType)
      return { student, previousType, changed: false };
    if (input.studentType !== "certificate_only") {
      tx.update(ref, { studentType: input.studentType, updatedAt: now });
      return {
        student: { ...student, studentType: input.studentType, updatedAt: now },
        previousType,
        changed: true,
      };
    }

    if (!hasStaffPermission(actor, "fees:write")) {
      throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
    }
    const certificateFeePaise = input.certificateFeePaise;
    if (
      certificateFeePaise === undefined ||
      !Number.isSafeInteger(certificateFeePaise) ||
      certificateFeePaise < 0 ||
      certificateFeePaise > 100_000_000
    ) {
      throw new AuthError(
        400,
        "INVALID_CERTIFICATE_FEE",
        "Enter a valid one-time certificate fee."
      );
    }
    const plans = db.collection("student_fee_plans");
    const snapshot = await tx.get(
      plans
        .where("instituteId", "==", student.instituteId)
        .where("studentId", "==", studentId)
    );
    const records = snapshot.docs.map((doc) => ({
      ref: doc.ref,
      plan: doc.data() as StudentFeePlanRecord,
    }));
    const preview: StudentTypeChangePreview = {
      currentPendingPaise: records.reduce((sum, { plan }) => sum + plan.pendingPaise, 0),
      newPendingPaise: certificateFeePaise,
      preservedPaidPaise: records.reduce((sum, { plan }) => sum + plan.paidPaise, 0),
      version: JSON.stringify([
        student.updatedAt,
        certificateFeePaise,
        ...records.map(({ ref, plan }) => [
          ref.id,
          plan.updatedAt,
          plan.totalFeePaise,
          plan.paidPaise,
          plan.discountPaise,
          plan.pendingPaise,
        ]),
      ]),
    };
    if (input.preview) return { preview, previousType, changed: false };
    if (input.confirmationVersion !== preview.version) {
      throw new AuthError(
        409,
        "FEE_PREVIEW_REQUIRED",
        "Review the current financial changes and confirm before saving."
      );
    }

    const batchRef = student.batchId
      ? db.collection("batches").doc(student.batchId)
      : null;
    const batch = batchRef
      ? ((await tx.get(batchRef)).data() as BatchRecord | undefined)
      : undefined;
    if (batchRef && batch?.instituteId === student.instituteId) {
      const assigned = await tx.get(
        studentsCollection()
          .where("instituteId", "==", student.instituteId)
          .where("batchId", "==", batchRef.id)
          .select("status", "seatRetained")
      );
      const occupied = assigned.docs.filter((doc) => {
        const other = doc.data();
        return (
          doc.id !== studentId && isStudentOccupyingSeat(other.status, other.seatRetained)
        );
      }).length;
      tx.update(batchRef, { enrolledCount: occupied, updatedAt: now });
    }

    const month = resolveFeeStartMonth(now);
    if (records.length === 0) {
      const id = `FPL_${studentId}`;
      tx.create(plans.doc(id), {
        id,
        instituteId: student.instituteId,
        studentId,
        studentName: student.fullName,
        studentCode: student.studentCode,
        courseName: student.courseName,
        createdAt: now,
        updatedAt: now,
        feeStartMonth: month,
        startDate: `${month}-01`,
        certificateFeePaise,
        totalFeePaise: certificateFeePaise,
        pendingPaise: certificateFeePaise,
        paidPaise: 0,
        discountPaise: 0,
      } satisfies StudentFeePlanRecord);
    }
    for (const [index, { ref: planRef, plan }] of records.entries()) {
      const nextFee = index === 0 ? certificateFeePaise : 0;
      const settled = Math.max(0, plan.paidPaise + plan.discountPaise);
      let remaining = settled;
      const retainedInstallments = computeMonthlyDueBreakdown(plan).installments.flatMap(
        (item) => {
          const amountPaise = Math.min(item.paidPaise, remaining);
          remaining -= amountPaise;
          if (!amountPaise) return [];
          const label =
            item.label === "Certificate Fee" ? "Previous Certificate Fee" : item.label;
          return [{ label, monthKey: item.monthKey, amountPaise }];
        }
      );
      if (remaining > 0) {
        retainedInstallments.push({
          label: "Prior Fee Credit",
          monthKey: resolveFeeStartMonth(plan.feeStartMonth, plan.createdAt, now),
          amountPaise: remaining,
        });
      }
      tx.update(planRef, {
        certificateFeePaise: nextFee,
        retainedInstallments,
        protectedInstallments: [],
        paidByLabel: {},
        monthlyFeePaise: 0,
        durationMonths: 0,
        admissionFeePaise: 0,
        feeStartMonth: month,
        startDate: `${month}-01`,
        totalFeePaise: settled + nextFee,
        pendingPaise: nextFee,
        updatedAt: now,
      });
    }
    const patch = {
      studentType: input.studentType,
      batchId: null,
      batchName: "",
      seatRetained: false,
      feeStartMonth: month,
      updatedAt: now,
    };
    tx.update(ref, patch);
    tx.set(db.collection("studentEnrollmentHistory").doc(historyId), {
      id: historyId,
      instituteId: student.instituteId,
      studentId,
      type: "student_type_change",
      previousBatchId: student.batchId ?? null,
      previousBatchName: student.batchName,
      newBatchId: null,
      newBatchName: "",
      financialImpactPaise: certificateFeePaise - preview.currentPendingPaise,
      effectiveDate: now.slice(0, 10),
      reason: input.reason?.trim() || "Converted to Certificate Only",
      actorUid: actor.uid,
      actorName: actor.email || actor.uid,
      createdAt: now,
    } satisfies StudentEnrollmentHistoryRecord);
    return { student: { ...student, ...patch }, previousType, changed: true };
  });

  if (result.preview) return { preview: result.preview };
  if (!result.student) return {};
  if (!result.changed) return { student: result.student };
  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: authorized.instituteId,
    targetId: studentId,
    metadata: {
      change: "student_type",
      previousType: result.previousType,
      newType: input.studentType,
      reason: input.reason?.trim() || "Student type updated",
    },
  });

  return { student: result.student };
}

export async function updateStudentTags(
  actor: SessionUser,
  studentId: string,
  tags: string[]
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const cleanTags = normalizeStudentTags(tags);
  const now = new Date().toISOString();

  await studentsCollection().doc(studentId).update({
    tags: cleanTags,
    updatedAt: now,
  });

  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      change: "student_tags",
      previousTags: (student.tags ?? []).join(", "),
      newTags: cleanTags.join(", "),
    },
  });

  return { ...student, tags: cleanTags, updatedAt: now };
}

export async function transferStudentBatch(
  actor: SessionUser,
  studentId: string,
  input: {
    batchId?: string | null;
    batchName: string;
    effectiveDate?: string;
    reason: string;
  }
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  if (student.studentType === "certificate_only" && (input.batchId || input.batchName)) {
    throw new AuthError(
      400,
      "CERTIFICATE_ONLY_BATCH",
      "Change the student type before assigning a batch."
    );
  }
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const effectiveDate = input.effectiveDate || now.slice(0, 10);

  if (input.batchId) {
    const batchDoc = await db.collection("batches").doc(input.batchId).get();
    const bData = batchDoc.data() as { instituteId?: string } | undefined;
    if (!batchDoc.exists || bData?.instituteId !== student.instituteId) {
      throw new AuthError(404, "BATCH_NOT_FOUND", "Target batch not found.");
    }
  }

  const prevBatchId = student.batchId ?? null;
  const prevBatchName = student.batchName;
  const newBatchId = input.batchId ?? null;
  const newBatchName = input.batchName.trim();

  const historyId = generateId("SEH");
  const historyRecord: StudentEnrollmentHistoryRecord = {
    id: historyId,
    instituteId: student.instituteId,
    studentId,
    type: "batch_transfer",
    previousCourseId: student.courseId ?? null,
    previousCourseName: student.courseName,
    newCourseId: student.courseId ?? null,
    newCourseName: student.courseName,
    previousBatchId: prevBatchId,
    previousBatchName: prevBatchName,
    newBatchId,
    newBatchName,
    effectiveDate,
    reason: input.reason.trim(),
    actorUid: actor.uid,
    actorName: actor.email || actor.uid,
    createdAt: now,
  };

  const batch = db.batch();
  batch.update(studentsCollection().doc(studentId), {
    batchId: newBatchId,
    batchName: newBatchName,
    updatedAt: now,
  });
  batch.set(db.collection("studentEnrollmentHistory").doc(historyId), historyRecord);
  await batch.commit();

  if (prevBatchId) await recalculateBatchCount(student.instituteId, prevBatchId, now);
  if (newBatchId && newBatchId !== prevBatchId) {
    await recalculateBatchCount(student.instituteId, newBatchId, now);
  }

  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      change: "batch_transfer",
      previousBatchId: prevBatchId,
      previousBatchName: prevBatchName,
      newBatchId,
      newBatchName,
      effectiveDate,
      reason: historyRecord.reason,
    },
  });

  return { ...student, batchId: newBatchId, batchName: newBatchName, updatedAt: now };
}

export async function transferStudentCourse(
  actor: SessionUser,
  studentId: string,
  input: {
    courseId?: string | null;
    courseName: string;
    batchId?: string | null;
    batchName?: string;
    sessionToDate?: string;
    adjustFeePaise?: number;
    effectiveDate?: string;
    reason: string;
  }
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  if (
    student.studentType === "certificate_only" &&
    (input.batchId || input.batchName || input.adjustFeePaise)
  ) {
    throw new AuthError(
      400,
      "CERTIFICATE_ONLY_COURSE_TRANSFER",
      "Certificate Only students can change courses without a batch or course fee adjustment."
    );
  }
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const effectiveDate = input.effectiveDate || now.slice(0, 10);

  if (input.courseId) {
    const courseDoc = await db.collection("courses").doc(input.courseId).get();
    const cData = courseDoc.data() as { instituteId?: string } | undefined;
    if (!courseDoc.exists || cData?.instituteId !== student.instituteId) {
      throw new AuthError(404, "COURSE_NOT_FOUND", "Target course not found.");
    }
  }
  if (input.batchId) {
    const batchDoc = await db.collection("batches").doc(input.batchId).get();
    const bData = batchDoc.data() as { instituteId?: string } | undefined;
    if (!batchDoc.exists || bData?.instituteId !== student.instituteId) {
      throw new AuthError(404, "BATCH_NOT_FOUND", "Target batch not found.");
    }
  }

  const prevBatchId = student.batchId ?? null;
  const newCourseId = input.courseId ?? null;
  const newCourseName = input.courseName.trim();
  const newBatchId = input.batchId !== undefined ? input.batchId : prevBatchId;
  const newBatchName = input.batchName?.trim() || student.batchName || "General Batch";
  const newEndDate = input.sessionToDate?.trim() || student.sessionToDate || null;
  const adjustFeePaise = Math.round(input.adjustFeePaise ?? 0);

  const historyId = generateId("SEH");
  const historyRecord: StudentEnrollmentHistoryRecord = {
    id: historyId,
    instituteId: student.instituteId,
    studentId,
    type: "course_transfer",
    previousCourseId: student.courseId ?? null,
    previousCourseName: student.courseName,
    newCourseId,
    newCourseName,
    previousBatchId: prevBatchId,
    previousBatchName: student.batchName,
    newBatchId: newBatchId ?? null,
    newBatchName,
    previousEndDate: student.sessionToDate ?? null,
    newEndDate,
    financialImpactPaise: adjustFeePaise,
    effectiveDate,
    reason: input.reason.trim(),
    actorUid: actor.uid,
    actorName: actor.email || actor.uid,
    createdAt: now,
  };

  await db.runTransaction(async (tx) => {
    const sRef = studentsCollection().doc(studentId);
    const sSnap = await tx.get(sRef);
    if (!sSnap.exists || sSnap.data()?.instituteId !== student.instituteId) {
      throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
    }

    if (adjustFeePaise !== 0 && hasStaffPermission(actor, "fees:write")) {
      const plansSnap = await tx.get(
        db
          .collection("student_fee_plans")
          .where("instituteId", "==", student.instituteId)
          .where("studentId", "==", studentId)
      );
      const planDoc = plansSnap.docs[0];
      if (planDoc) {
        const plan = planDoc.data() as StudentFeePlanRecord;
        const nextTotal = Math.max(
          plan.paidPaise + plan.discountPaise,
          plan.totalFeePaise + adjustFeePaise
        );
        const nextPending = Math.max(0, nextTotal - plan.paidPaise - plan.discountPaise);
        tx.update(planDoc.ref, {
          totalFeePaise: nextTotal,
          pendingPaise: nextPending,
          updatedAt: now,
        });
      }
    }

    tx.update(sRef, {
      courseId: newCourseId,
      courseName: newCourseName,
      batchId: newBatchId ?? null,
      batchName: newBatchName,
      ...(newEndDate ? { sessionToDate: newEndDate } : {}),
      updatedAt: now,
    });
    tx.set(db.collection("studentEnrollmentHistory").doc(historyId), historyRecord);
  });

  if (prevBatchId && prevBatchId !== newBatchId) {
    await recalculateBatchCount(student.instituteId, prevBatchId, now);
  }
  if (newBatchId && newBatchId !== prevBatchId) {
    await recalculateBatchCount(student.instituteId, newBatchId, now);
  }

  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      change: "course_transfer",
      previousCourseName: student.courseName,
      newCourseName,
      previousBatchName: student.batchName,
      newBatchName,
      financialImpactPaise: adjustFeePaise,
      reason: historyRecord.reason,
    },
  });

  return {
    ...student,
    courseId: newCourseId,
    courseName: newCourseName,
    batchId: newBatchId ?? null,
    batchName: newBatchName,
    ...(newEndDate ? { sessionToDate: newEndDate } : {}),
    updatedAt: now,
  };
}

export async function extendCourseDuration(
  actor: SessionUser,
  studentId: string,
  input: { newEndDate: string; additionalFeePaise?: number; reason: string }
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const additionalFeePaise = Math.max(0, Math.round(input.additionalFeePaise ?? 0));

  const historyId = generateId("SEH");
  const historyRecord: StudentEnrollmentHistoryRecord = {
    id: historyId,
    instituteId: student.instituteId,
    studentId,
    type: "duration_extension",
    previousCourseId: student.courseId ?? null,
    previousCourseName: student.courseName,
    newCourseId: student.courseId ?? null,
    newCourseName: student.courseName,
    previousEndDate: student.sessionToDate ?? null,
    newEndDate: input.newEndDate,
    financialImpactPaise: additionalFeePaise,
    effectiveDate: now.slice(0, 10),
    reason: input.reason.trim(),
    actorUid: actor.uid,
    actorName: actor.email || actor.uid,
    createdAt: now,
  };

  await db.runTransaction(async (tx) => {
    const sRef = studentsCollection().doc(studentId);
    const sSnap = await tx.get(sRef);
    if (!sSnap.exists || sSnap.data()?.instituteId !== student.instituteId) {
      throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
    }
    if (additionalFeePaise > 0 && hasStaffPermission(actor, "fees:write")) {
      const plansSnap = await tx.get(
        db
          .collection("student_fee_plans")
          .where("instituteId", "==", student.instituteId)
          .where("studentId", "==", studentId)
      );
      const planDoc = plansSnap.docs[0];
      if (planDoc) {
        const plan = planDoc.data() as StudentFeePlanRecord;
        const nextTotal = plan.totalFeePaise + additionalFeePaise;
        const nextPending = Math.max(0, nextTotal - plan.paidPaise - plan.discountPaise);
        tx.update(planDoc.ref, {
          totalFeePaise: nextTotal,
          pendingPaise: nextPending,
          updatedAt: now,
        });
      }
    }
    tx.update(sRef, {
      sessionToDate: input.newEndDate,
      updatedAt: now,
    });
    tx.set(db.collection("studentEnrollmentHistory").doc(historyId), historyRecord);
  });

  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      change: "duration_extension",
      previousEndDate: student.sessionToDate ?? null,
      newEndDate: input.newEndDate,
      additionalFeePaise,
      reason: historyRecord.reason,
    },
  });

  return { ...student, sessionToDate: input.newEndDate, updatedAt: now };
}

export async function setStudentFeeFreeze(
  actor: SessionUser,
  studentId: string,
  input: { frozen: boolean; reason: string }
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const now = new Date().toISOString();

  await studentsCollection()
    .doc(studentId)
    .update({
      feeFrozen: input.frozen,
      feeFrozenAt: input.frozen ? now : null,
      feeFrozenReason: input.frozen ? input.reason.trim() : null,
      updatedAt: now,
    });

  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      change: input.frozen ? "fee_frozen" : "fee_unfrozen",
      reason: input.reason.trim(),
    },
  });

  return {
    ...student,
    feeFrozen: input.frozen,
    feeFrozenAt: input.frozen ? now : null,
    feeFrozenReason: input.frozen ? input.reason.trim() : null,
    updatedAt: now,
  };
}

export async function applyStudentFeeWaiver(
  actor: SessionUser,
  studentId: string,
  input: {
    amountPaise: number;
    waiverType: "partial" | "full";
    reason: string;
    idempotencyKey?: string;
  }
) {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const waiverDocId = input.idempotencyKey
    ? `waiver_${student.instituteId}_${studentId}_${input.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, "")}`
    : generateId("WVR");

  const result = await db.runTransaction(async (tx) => {
    const waiverRef = db.collection("fee_waivers").doc(waiverDocId);
    const existingWaiver = await tx.get(waiverRef);
    if (existingWaiver.exists) {
      return { idempotentReplay: true, waiver: existingWaiver.data() };
    }

    const plansSnap = await tx.get(
      db
        .collection("student_fee_plans")
        .where("instituteId", "==", student.instituteId)
        .where("studentId", "==", studentId)
    );
    const planDoc = plansSnap.docs[0];
    if (!planDoc) {
      throw new AuthError(
        404,
        "FEE_PLAN_NOT_FOUND",
        "No fee plan found for this student."
      );
    }

    const plan = planDoc.data() as StudentFeePlanRecord;
    const requestedPaise =
      input.waiverType === "full" ? plan.pendingPaise : input.amountPaise;
    const impact = computeFeeWaiverImpact(plan.pendingPaise, requestedPaise);
    if (!impact.valid) {
      throw new AuthError(
        400,
        "INVALID_WAIVER",
        impact.error ?? "Invalid waiver amount."
      );
    }

    const nextDiscount = (plan.discountPaise || 0) + impact.appliedPaise;
    const nextPending = Math.max(0, plan.totalFeePaise - plan.paidPaise - nextDiscount);
    const waiverRecord = {
      id: waiverDocId,
      instituteId: student.instituteId,
      studentId,
      studentCode: student.studentCode,
      feePlanId: planDoc.id,
      waiverType: input.waiverType,
      amountPaise: impact.appliedPaise,
      previousPendingPaise: plan.pendingPaise,
      newPendingPaise: nextPending,
      reason: input.reason.trim(),
      actorUid: actor.uid,
      actorName: actor.email || actor.uid,
      createdAt: now,
    };

    tx.update(planDoc.ref, {
      discountPaise: nextDiscount,
      pendingPaise: nextPending,
      updatedAt: now,
    });
    tx.set(waiverRef, waiverRecord);

    return { idempotentReplay: false, waiver: waiverRecord };
  });

  if (!result.idempotentReplay) {
    await recordAuditLog({
      action: "STUDENT_UPDATED",
      actorUid: actor.uid,
      actorRole: actor.role,
      instituteId: student.instituteId,
      targetId: studentId,
      metadata: {
        change: "fee_waiver",
        waiverId: waiverDocId,
        waiverType: input.waiverType,
        amountPaise: Number(result.waiver?.amountPaise ?? 0),
        reason: input.reason.trim(),
      },
    });
  }

  return result;
}

export async function reactivateStudent(
  actor: SessionUser,
  studentId: string,
  input: {
    effectiveDate?: string;
    batchId?: string | null;
    batchName?: string;
    restorePortalAccess?: boolean;
    resumeFees?: boolean;
    reason: string;
  }
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  if (!isStudentEligibleForReactivation(student.status)) {
    throw new AuthError(
      400,
      "NOT_ELIGIBLE",
      `Student in '${student.status}' status is not eligible for reactivation.`
    );
  }

  const db = getAdminFirestore();
  const auth = getAdminAuth();
  const now = new Date().toISOString();
  const effectiveDate = input.effectiveDate || now.slice(0, 10);
  const restorePortal = input.restorePortalAccess !== false;
  const resumeFees = input.resumeFees !== false;

  const prevBatchId = student.batchId ?? null;
  const nextBatchId = input.batchId !== undefined ? input.batchId : prevBatchId;
  const nextBatchName = input.batchName?.trim() || student.batchName;
  if (student.studentType === "certificate_only" && (nextBatchId || nextBatchName)) {
    throw new AuthError(
      400,
      "CERTIFICATE_ONLY_BATCH",
      "Change the student type before assigning a batch."
    );
  }

  if (restorePortal) {
    await auth.updateUser(student.uid, { disabled: false });
  }

  const statusHistoryId = generateId("SSH");
  const enrollHistoryId = generateId("SEH");

  const batch = db.batch();
  const patch: Partial<StudentRecord> = {
    status: "active",
    batchId: nextBatchId ?? null,
    batchName: nextBatchName,
    feePaused: !resumeFees,
    feePausedAt: resumeFees ? null : now,
    feeFrozen: resumeFees ? false : (student.feeFrozen ?? false),
    seatRetained: true,
    portalAccessEnabled: restorePortal,
    leaveStartDate: null,
    expectedReturnDate: null,
    leaveFeePolicy: null,
    statusReason: input.reason.trim(),
    statusEffectiveDate: effectiveDate,
    updatedAt: now,
  };
  batch.update(studentsCollection().doc(studentId), patch);
  batch.update(usersCollection().doc(student.uid), {
    disabled: !restorePortal,
    updatedAt: now,
  });
  batch.update(loginMappingsCollection().doc(`student_${student.studentCode}`), {
    active: restorePortal,
    updatedAt: now,
  });
  batch.set(db.collection("studentStatusHistory").doc(statusHistoryId), {
    id: statusHistoryId,
    instituteId: student.instituteId,
    studentId,
    studentCode: student.studentCode,
    studentName: student.fullName,
    previousStatus: student.status,
    newStatus: "active",
    effectiveDate,
    reason: input.reason.trim(),
    seatRetained: true,
    portalAccessDisabled: !restorePortal,
    feePaused: !resumeFees,
    changedByUid: actor.uid,
    changedByName: actor.email || actor.uid,
    changedAt: now,
  });
  batch.set(db.collection("studentEnrollmentHistory").doc(enrollHistoryId), {
    id: enrollHistoryId,
    instituteId: student.instituteId,
    studentId,
    type: "reenrollment",
    previousCourseId: student.courseId ?? null,
    previousCourseName: student.courseName,
    newCourseId: student.courseId ?? null,
    newCourseName: student.courseName,
    previousBatchId: prevBatchId,
    previousBatchName: student.batchName,
    newBatchId: nextBatchId ?? null,
    newBatchName: nextBatchName,
    financialImpactPaise: 0,
    effectiveDate,
    reason: input.reason.trim(),
    actorUid: actor.uid,
    actorName: actor.email || actor.uid,
    createdAt: now,
  } satisfies StudentEnrollmentHistoryRecord);
  await batch.commit();

  if (prevBatchId) await recalculateBatchCount(student.instituteId, prevBatchId, now);
  if (nextBatchId && nextBatchId !== prevBatchId) {
    await recalculateBatchCount(student.instituteId, nextBatchId, now);
  }

  await recordAuditLog({
    action: "STUDENT_STATUS_CHANGED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      change: "reactivated",
      previousStatus: student.status,
      newStatus: "active",
      effectiveDate,
      reason: input.reason.trim(),
      restorePortal,
      resumeFees,
    },
  });

  return { ...student, ...patch, updatedAt: now };
}

export async function archiveStudent(
  actor: SessionUser,
  studentId: string,
  input: { reason: string }
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();
  const auth = getAdminAuth();
  const now = new Date().toISOString();

  await auth.updateUser(student.uid, { disabled: true });
  await auth.revokeRefreshTokens(student.uid);

  const historyId = generateId("SSH");
  const batch = db.batch();
  const patch: Partial<StudentRecord> = {
    status: "deleted",
    feePaused: true,
    seatRetained: false,
    portalAccessEnabled: false,
    archivedAt: now,
    archivedBy: actor.uid,
    archiveReason: input.reason.trim(),
    deletedAt: now,
    deletedBy: actor.uid,
    deletionReason: input.reason.trim(),
    updatedAt: now,
  };
  batch.update(studentsCollection().doc(studentId), patch);
  batch.update(usersCollection().doc(student.uid), { disabled: true, updatedAt: now });
  batch.update(loginMappingsCollection().doc(`student_${student.studentCode}`), {
    active: false,
    updatedAt: now,
  });
  batch.set(db.collection("studentStatusHistory").doc(historyId), {
    id: historyId,
    instituteId: student.instituteId,
    studentId,
    studentCode: student.studentCode,
    studentName: student.fullName,
    previousStatus: student.status,
    newStatus: "deleted",
    effectiveDate: now.slice(0, 10),
    reason: input.reason.trim(),
    seatRetained: false,
    portalAccessDisabled: true,
    feePaused: true,
    changedByUid: actor.uid,
    changedByName: actor.email || actor.uid,
    changedAt: now,
  });
  await batch.commit();

  if (student.batchId) {
    await recalculateBatchCount(student.instituteId, student.batchId, now);
  }

  await recordAuditLog({
    action: "STUDENT_DELETED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      previousStatus: student.status,
      reason: input.reason.trim(),
      archived: true,
    },
  });

  return { ...student, ...patch, updatedAt: now };
}

export async function listStudentEnrollmentHistory(
  actor: SessionUser,
  studentId: string
): Promise<StudentEnrollmentHistoryRecord[]> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const snap = await getAdminFirestore()
    .collection("studentEnrollmentHistory")
    .where("instituteId", "==", student.instituteId)
    .where("studentId", "==", studentId)
    .get();
  return snap.docs
    .map((d) => d.data() as StudentEnrollmentHistoryRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listStudentDocuments(
  actor: SessionUser,
  studentId: string
): Promise<StudentDocumentRecord[]> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const snap = await studentsCollection()
    .doc(student.id)
    .collection("documents")
    .orderBy("uploadedAt", "desc")
    .limit(50)
    .get();
  return snap.docs
    .map((d) => ({ ...(d.data() as StudentDocumentRecord), id: d.id }))
    .filter((d) => d.instituteId === student.instituteId);
}

export async function addStudentDocument(
  actor: SessionUser,
  studentId: string,
  input: {
    title: string;
    category: StudentDocumentRecord["category"];
    url: string;
    notes?: string;
  }
): Promise<StudentDocumentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const now = new Date().toISOString();
  const ref = studentsCollection().doc(student.id).collection("documents").doc();
  const record: StudentDocumentRecord = {
    id: ref.id,
    instituteId: student.instituteId,
    title: input.title.trim(),
    category: input.category,
    url: input.url.trim(),
    notes: input.notes?.trim() || null,
    uploadedByUid: actor.uid,
    uploadedByName: actor.email || actor.uid,
    uploadedAt: now,
  };
  await ref.set(record);
  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: { change: "document_added", documentId: ref.id, title: record.title },
  });
  return record;
}

export async function deleteStudentDocument(
  actor: SessionUser,
  studentId: string,
  documentId: string
): Promise<void> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const ref = studentsCollection()
    .doc(student.id)
    .collection("documents")
    .doc(documentId);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.instituteId !== student.instituteId) {
    throw new AuthError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
  }
  await ref.delete();
  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: { change: "document_deleted", documentId },
  });
}

export async function updateStudentProfileNoteStatus(
  actor: SessionUser,
  studentId: string,
  noteId: string,
  status: "pending" | "completed"
): Promise<void> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const ref = studentsCollection()
    .doc(student.id)
    .collection("profile_notes")
    .doc(noteId);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.instituteId !== student.instituteId) {
    throw new AuthError(404, "NOTE_NOT_FOUND", "Note not found.");
  }
  await ref.update({
    status,
    completedAt: status === "completed" ? new Date().toISOString() : null,
  });
}

export async function checkStudentCertificateEligibilitySummary(
  actor: SessionUser,
  studentId: string
) {
  if (
    !hasStaffPermission(actor, "certificates:read") &&
    !hasStaffPermission(actor, "students:read")
  ) {
    throw new AuthError(403, "FORBIDDEN", "Missing permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();

  const checks: Array<{ key: string; label: string; passed: boolean; detail: string }> =
    [];

  if (student.studentType === "certificate_only") {
    const plans = await db
      .collection("student_fee_plans")
      .where("instituteId", "==", student.instituteId)
      .where("studentId", "==", student.id)
      .select("pendingPaise")
      .get();
    const completed = student.status === "completed";
    const settled =
      !plans.empty && plans.docs.every((doc) => (doc.data().pendingPaise ?? 0) <= 0);
    return {
      eligible: completed && settled,
      requiresAuthorization: true,
      allowManualOverride: false,
      checks: [
        {
          key: "course_completion",
          label: "Completion status",
          passed: completed,
          detail: completed
            ? "Student marked as Completed."
            : "Mark the student Completed.",
        },
        {
          key: "certificate_fee",
          label: "Certificate fee",
          passed: settled,
          detail: settled ? "Fee settled." : "Settle the certificate fee.",
        },
      ],
    };
  }

  const settings = await getCertificateEligibilitySettings();
  if (settings.requireCourseCompletion) {
    const passed = student.status === "completed";
    checks.push({
      key: "course_completion",
      label: "Course completion status",
      passed,
      detail: passed
        ? "Student marked as Completed."
        : `Current status is ${student.status}. Mark Completed when finished.`,
    });
  }

  if (settings.enableDurationRestriction && !settings.allowEarlyIssuance) {
    let durationMonths = 0;
    if (student.courseId) {
      const cSnap = await db.collection("courses").doc(student.courseId).get();
      const cData = cSnap.data() as { durationMonths?: number } | undefined;
      if (typeof cData?.durationMonths === "number")
        durationMonths = cData.durationMonths;
    }
    if (durationMonths > 0) {
      const start = new Date(student.admissionDate || student.createdAt);
      const eligible = new Date(start.getTime());
      eligible.setUTCMonth(eligible.getUTCMonth() + durationMonths);
      const passed = Date.now() >= eligible.getTime();
      checks.push({
        key: "duration",
        label: `Minimum duration (${durationMonths} mo)`,
        passed,
        detail: passed
          ? "Course duration requirement satisfied."
          : `Eligible on ${eligible.toISOString().slice(0, 10)}.`,
      });
    }
  }

  if (settings.requireExamResult || settings.requirePassingMarks) {
    const marksSnap = await db
      .collection("marksheets")
      .where("instituteId", "==", student.instituteId)
      .where("studentId", "==", student.id)
      .get();
    const published = marksSnap.docs
      .map(
        (d) =>
          d.data() as {
            published?: boolean;
            revoked?: boolean;
            passed?: boolean;
            percentage?: number;
          }
      )
      .filter((m) => m.published && !m.revoked);
    if (settings.requireExamResult) {
      checks.push({
        key: "exam_result",
        label: "Published exam result",
        passed: published.length > 0,
        detail:
          published.length > 0
            ? `${published.length} published marksheet(s) found.`
            : "No published marksheet found yet.",
      });
    }
    if (settings.requirePassingMarks) {
      const hasPass = published.some(
        (m) => m.passed === true || (m.percentage ?? 0) >= 33
      );
      checks.push({
        key: "passing_marks",
        label: "Passing marks requirement",
        passed: hasPass,
        detail: hasPass ? "Passing marks verified." : "No passing result recorded yet.",
      });
    }
  }

  const allPassed = checks.every((c) => c.passed);
  return {
    eligible: allPassed,
    checks,
    requiresAuthorization: true,
    allowManualOverride: settings.allowManualOverride,
  };
}
