import "server-only";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import { resolveFeeStartMonth, rescheduleFeePlan } from "@/lib/finance/monthly-dues";
import {
  admissionOperationsCollection,
  auditLogsCollection,
  institutesCollection,
  loginMappingsCollection,
  studentsCollection,
  usersCollection,
} from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId, generateStudentCode } from "@/lib/utils/ids";
import { generateTemporaryPassword } from "@/lib/utils/password";
import { resolveAuthoritativeAdmissionChargePaise } from "@/lib/utils/pricing";
import { recordAuditLog } from "./audit.service";
import {
  applyWalletDebitInTransaction,
  InsufficientWalletBalanceError,
  resolveWalletBuckets,
} from "./wallet.service";
import { validateCourseAndBatchRelationship } from "./academic.service";
import {
  isStudentOccupyingSeat,
  STUDENT_STATUS_META,
  validateStatusTransition,
} from "@/lib/students/lifecycle";
import { summarizeAttendanceRecords } from "@/lib/attendance/helpers";
import { getAttendanceSettingsByInstituteId } from "./attendance.service";
import type { AdmitStudentInput, UpdateStudentInput } from "@/lib/validation/student";
import type { SessionUser } from "@/types/auth";
import type { BatchRecord, CourseRecord, StudentFeePlanRecord } from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

export async function listInstituteStudents(
  actor: SessionUser,
  includeDeleted = false,
  excludeCompleted = false
): Promise<StudentRecord[]> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await studentsCollection().where("instituteId", "==", institute.id).get();
  return snap.docs
    .map((d) => d.data())
    .filter((s) => includeDeleted || s.status !== "deleted")
    .filter((s) => !excludeCompleted || s.status !== "completed")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200);
}

export async function listInstituteStudentsPaginated(
  actor: SessionUser,
  filter: {
    search?: string | undefined;
    status?: "all" | "active" | "disabled" | "deleted" | undefined;
    page?: number | undefined;
    pageSize?: number | undefined;
    excludeCompleted?: boolean | undefined;
  } = {}
) {
  let items = await listInstituteStudents(
    actor,
    filter.status === "deleted",
    filter.excludeCompleted
  );

  if (filter.status && filter.status !== "all") {
    items = items.filter((s) => s.status === filter.status);
  }
  if (filter.search) {
    const q = filter.search.trim().toLowerCase();
    items = items.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.courseName.toLowerCase().includes(q) ||
        s.batchName.toLowerCase().includes(q)
    );
  }

  const pageSize = Math.min(Math.max(filter.pageSize ?? 15, 1), 50);
  const total = items.length;
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(filter.page ?? 1, 1), totalPages);
  const offset = (page - 1) * pageSize;

  const pageItems = items.slice(offset, offset + pageSize);
  const instId = pageItems[0]?.instituteId ?? actor.instituteId;

  const marksheetByStudentId = new Map<string, { id: string; createdAt: string }>();
  const certificateByStudentId = new Map<string, { id: string; issuedAt: string }>();

  if (pageItems.length > 0 && instId) {
    const db = getAdminFirestore();
    const [msSnap, certSnap] = await Promise.all([
      db.collection("marksheets").where("instituteId", "==", instId).get(),
      db.collection("certificates").where("instituteId", "==", instId).get(),
    ]);
    for (const d of msSnap.docs) {
      const data = d.data() as {
        id?: string;
        studentId?: string;
        published?: boolean;
        createdAt?: string;
      };
      if (!data.studentId) continue;
      const msId = data.id ?? d.id;
      const createdAt = data.createdAt ?? "";
      const prev = marksheetByStudentId.get(data.studentId);
      if (!prev || createdAt > prev.createdAt) {
        marksheetByStudentId.set(data.studentId, { id: msId, createdAt });
      }
    }
    for (const d of certSnap.docs) {
      const data = d.data() as {
        id?: string;
        studentId?: string;
        status?: string;
        issuedAt?: string;
      };
      if (!data.studentId || data.status === "revoked") continue;
      const certId = data.id ?? d.id;
      const issuedAt = data.issuedAt ?? "";
      const prev = certificateByStudentId.get(data.studentId);
      if (!prev || issuedAt > prev.issuedAt) {
        certificateByStudentId.set(data.studentId, { id: certId, issuedAt });
      }
    }
  }

  const enrichedItems = pageItems.map((s) => ({
    ...s,
    marksheetId: marksheetByStudentId.get(s.id)?.id ?? null,
    certificateId: certificateByStudentId.get(s.id)?.id ?? null,
  }));

  return {
    items: enrichedItems,
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getStudentAuditHistory(actor: SessionUser, studentId: string) {
  const student = await getInstituteStudentById(actor, studentId);
  const snap = await auditLogsCollection().where("targetId", "==", student.id).get();
  return snap.docs
    .map((d) => d.data())
    .filter((log) => log.instituteId === student.instituteId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 25);
}

export async function getInstituteStudentById(
  actor: SessionUser,
  studentId: string
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await studentsCollection().doc(studentId).get();
  const student = snap.data();

  if (!snap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }
  return student;
}

export async function getStudentFeeStartMonthForEdit(student: StudentRecord) {
  if (student.feeStartMonth) return student.feeStartMonth;
  const plans = await getAdminFirestore()
    .collection("student_fee_plans")
    .where("instituteId", "==", student.instituteId)
    .where("studentId", "==", student.id)
    .limit(1)
    .get();
  const plan = plans.docs[0]?.data();
  return resolveFeeStartMonth(
    plan?.feeStartMonth,
    plan?.startDate,
    plan?.createdAt,
    student.sessionFromDate,
    student.admissionDate,
    student.createdAt
  );
}

export const CHARGEABLE_PROFILE_FIELDS = [
  "fullName",
  "courseName",
  "batchName",
  "courseId",
  "batchId",
] as const;

/**
 * Pure helper to detect which configured chargeable profile fields changed.
 * Non-chargeable fields (phone, address, guardianName, guardianPhone) never trigger a fee.
 * Exported for unit testing.
 */
export function detectChargeableProfileChanges(
  existing: Pick<
    StudentRecord,
    "fullName" | "courseName" | "batchName" | "courseId" | "batchId"
  >,
  input: Pick<
    UpdateStudentInput,
    "fullName" | "courseName" | "batchName" | "courseId" | "batchId"
  >
): Array<{ field: string; before: string | null; after: string | null }> {
  const changes: Array<{ field: string; before: string | null; after: string | null }> =
    [];
  if (existing.fullName.trim() !== input.fullName.trim()) {
    changes.push({
      field: "fullName",
      before: existing.fullName,
      after: input.fullName.trim(),
    });
  }
  if (existing.courseName.trim() !== input.courseName.trim()) {
    changes.push({
      field: "courseName",
      before: existing.courseName,
      after: input.courseName.trim(),
    });
  }
  if (existing.batchName.trim() !== input.batchName.trim()) {
    changes.push({
      field: "batchName",
      before: existing.batchName,
      after: input.batchName.trim(),
    });
  }
  if ((existing.courseId ?? null) !== (input.courseId ?? null)) {
    changes.push({
      field: "courseId",
      before: existing.courseId ?? null,
      after: input.courseId ?? null,
    });
  }
  if ((existing.batchId ?? null) !== (input.batchId ?? null)) {
    changes.push({
      field: "batchId",
      before: existing.batchId ?? null,
      after: input.batchId ?? null,
    });
  }
  return changes;
}

export async function admitStudent(
  actor: SessionUser,
  input: AdmitStudentInput
): Promise<{
  student: StudentRecord;
  credentials: {
    studentCode: string;
    loginEmail: string;
    temporaryPassword: string;
    activationUrl?: string | null;
  } | null;
  walletBalancePaise: number;
  alreadyProcessed?: boolean;
}> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }

  const institute = await resolveAuthorizedInstitute(actor);
  const certificateOnly = input.studentType === "certificate_only";
  if (certificateOnly && !hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  let courseData: { defaultCourseKey?: string; admissionFeePaise?: number } | undefined;
  if (input.courseId) {
    const courseSnap = await getAdminFirestore()
      .collection("courses")
      .doc(input.courseId)
      .get();
    courseData = courseSnap.data() as
      { defaultCourseKey?: string; admissionFeePaise?: number } | undefined;
  }
  const admissionFeePaise = resolveAuthoritativeAdmissionChargePaise(
    institute.pricing.admissionFeePaise,
    certificateOnly ? undefined : courseData
  );
  const wallet = resolveWalletBuckets(institute);

  const idempotencyKey = input.idempotencyKey?.trim() || generateId("ADM_OP");
  const opDocId = `${institute.id}_${idempotencyKey}`;
  const opRef = admissionOperationsCollection().doc(opDocId);

  const existingOpSnap = await opRef.get();
  const existingOp = existingOpSnap.data();
  if (existingOpSnap.exists && existingOp) {
    if (existingOp.status === "completed" && existingOp.studentId) {
      const existingStudentSnap = await studentsCollection()
        .doc(existingOp.studentId)
        .get();
      const existingStudent = existingStudentSnap.data();
      if (existingStudent) {
        return {
          student: existingStudent,
          credentials: null,
          walletBalancePaise: wallet.totalSpendableBalancePaise,
          alreadyProcessed: true,
        };
      }
    }
    if (existingOp.status === "pending" || existingOp.status === "auth_created") {
      throw new AuthError(
        409,
        "ADMISSION_IN_PROGRESS",
        "An admission with this idempotency key is already in progress."
      );
    }
  }

  if (wallet.totalSpendableBalancePaise < admissionFeePaise) {
    throw new InsufficientWalletBalanceError(
      admissionFeePaise,
      wallet.totalSpendableBalancePaise
    );
  }

  const normalizedEmail = input.email.toLowerCase();
  const studentId = generateId("STU");
  const studentCode = generateStudentCode(institute.name || institute.code);
  const temporaryPassword = generateTemporaryPassword(10);
  const auth = getAdminAuth();
  const db = getAdminFirestore();
  const opCreatedAt = new Date().toISOString();

  await opRef.set({
    id: opDocId,
    idempotencyKey,
    instituteId: institute.id,
    actorUid: actor.uid,
    studentId,
    studentCode,
    authUid: null,
    email: normalizedEmail,
    admissionFeePaise,
    status: "pending",
    failureReason: null,
    createdAt: opCreatedAt,
    updatedAt: opCreatedAt,
  });

  let createdUid: string | null = null;

  try {
    const authUser = await auth
      .createUser({
        email: normalizedEmail,
        password: temporaryPassword,
        displayName: input.fullName,
        disabled: false,
      })
      .catch((err: unknown) => {
        const code = (err as { code?: string } | null)?.code;
        if (code === "auth/email-already-exists") {
          throw new AuthError(
            409,
            "EMAIL_ALREADY_EXISTS",
            `The email "${normalizedEmail}" is already registered to another account. Please use a unique student email.`
          );
        }
        if (code === "auth/invalid-email") {
          throw new AuthError(
            400,
            "INVALID_EMAIL",
            "Please enter a valid student email."
          );
        }
        throw err;
      });
    createdUid = authUser.uid;

    await opRef.update({
      authUid: createdUid,
      status: "auth_created",
      updatedAt: new Date().toISOString(),
    });

    await auth.setCustomUserClaims(createdUid, {
      role: "student",
      instituteId: institute.id,
      studentId,
      permissions: [],
      mustChangePassword: true,
    });

    const now = new Date().toISOString();
    const feeStartMonth = resolveFeeStartMonth(
      input.feeStartMonth,
      input.sessionFromDate,
      input.admissionDate,
      now
    );
    const studentRecord: StudentRecord = {
      id: studentId,
      studentCode,
      instituteId: institute.id,
      uid: createdUid,
      fullName: input.fullName,
      email: normalizedEmail,
      phone: input.phone,
      guardianName: input.guardianName ?? "",
      motherName: input.motherName ?? "",
      guardianPhone: input.guardianPhone ?? "",
      dob: input.dob ?? "",
      ...(input.gender ? { gender: input.gender } : {}),
      sessionFromDate: input.sessionFromDate ?? "",
      feeStartMonth,
      sessionToDate: input.sessionToDate ?? "",
      qualification: input.qualification ?? "",
      idProofType: input.idProofType ?? "",
      idProofNumber: input.idProofNumber ?? "",
      photoDataUrl: input.photoDataUrl ?? "",
      address: input.address ?? "",
      admissionDate: input.admissionDate || now.slice(0, 10),
      courseId: input.courseId ?? null,
      batchId: certificateOnly ? null : (input.batchId ?? null),
      courseName: input.courseName,
      batchName: certificateOnly ? "" : input.batchName,
      studentType: input.studentType ?? "regular",
      status: "active",
      mustChangePassword: true,
      createdAt: now,
      updatedAt: now,
    };

    let admittedCourse: CourseRecord | undefined;
    let admittedBatch: BatchRecord | undefined;
    let nextBatchEnrolledCount = 0;

    const debitTx = await db.runTransaction(async (tx) => {
      const instRef = institutesCollection().doc(institute.id);
      const instSnap = await tx.get(instRef);
      const latestInstitute = instSnap.data();
      if (!instSnap.exists || !latestInstitute || latestInstitute.status !== "active") {
        throw new AuthError(423, "INSTITUTE_SUSPENDED", "Institute is not active.");
      }

      if (certificateOnly && input.courseId) {
        const course = (
          await tx.get(db.collection("courses").doc(input.courseId))
        ).data() as CourseRecord | undefined;
        if (
          !course ||
          course.instituteId !== institute.id ||
          course.status !== "active"
        ) {
          throw new AuthError(404, "COURSE_NOT_FOUND", "Selected course not found.");
        }
      } else if (input.courseId && input.batchId) {
        const courseRef = db.collection("courses").doc(input.courseId);
        const batchRef = db.collection("batches").doc(input.batchId);
        const [courseSnap, batchSnap] = await Promise.all([
          tx.get(courseRef),
          tx.get(batchRef),
        ]);
        const validated = validateCourseAndBatchRelationship({
          instituteId: institute.id,
          course: courseSnap.data() as CourseRecord | undefined,
          batch: batchSnap.data() as BatchRecord | undefined,
        });
        admittedCourse = validated.course;
        admittedBatch = validated.batch;

        const batchStudentsSnap = await tx.get(
          studentsCollection()
            .where("instituteId", "==", institute.id)
            .where("batchId", "==", input.batchId)
        );
        const occupiedSeats = batchStudentsSnap.docs.filter((d) => {
          const s = d.data();
          return isStudentOccupyingSeat(s.status, s.seatRetained);
        }).length;

        if (occupiedSeats >= validated.batch.capacity) {
          throw new AuthError(
            409,
            "BATCH_FULL",
            `Batch "${validated.batch.name}" is full (${occupiedSeats}/${validated.batch.capacity} seats occupied).`
          );
        }
        nextBatchEnrolledCount = occupiedSeats + 1;
      }

      // All Firestore transaction reads MUST happen before any tx.set / tx.update
      const feePlanId = `FPL_${studentId}`;
      const feePlanRef = db.collection("student_fee_plans").doc(feePlanId);
      const shouldCreateFeePlan =
        certificateOnly ||
        (Boolean(admittedCourse) &&
          ((admittedCourse?.feePaise ?? 0) > 0 ||
            (admittedCourse?.monthlyFeePaise ?? 0) > 0));
      const existingPlanSnap = shouldCreateFeePlan ? await tx.get(feePlanRef) : null;

      if (input.batchId && admittedBatch) {
        const batchRef = db.collection("batches").doc(input.batchId);
        tx.update(batchRef, {
          enrolledCount: nextBatchEnrolledCount,
          updatedAt: now,
        });
      }

      const txRecord = applyWalletDebitInTransaction(tx, latestInstitute, {
        instituteId: institute.id,
        amountPaise: admissionFeePaise,
        reason: "student_admission",
        ledgerType: "admission_debit",
        referenceId: studentId,
        idempotencyKey: opDocId,
        actorUid: actor.uid,
        note: `Admission fee for ${input.fullName} (${studentCode})`,
      });

      tx.set(studentsCollection().doc(studentId), studentRecord);

      if (shouldCreateFeePlan && existingPlanSnap && !existingPlanSnap.exists) {
        const startDate = `${feeStartMonth}-01`;
        const totalFeePaise = certificateOnly
          ? (input.certificateFeePaise ?? 0)
          : Math.max(0, admittedCourse?.feePaise ?? 0);
        tx.set(feePlanRef, {
          id: feePlanId,
          instituteId: institute.id,
          studentId,
          studentCode,
          studentName: input.fullName,
          courseName: admittedCourse?.name ?? input.courseName,
          totalFeePaise,
          discountPaise: 0,
          paidPaise: 0,
          pendingPaise: totalFeePaise,
          ...(certificateOnly
            ? { certificateFeePaise: totalFeePaise }
            : {
                monthlyFeePaise: admittedCourse?.monthlyFeePaise ?? 0,
                durationMonths: admittedCourse?.durationMonths ?? 0,
                admissionFeePaise: admittedCourse?.admissionFeePaise ?? 0,
              }),
          startDate,
          feeStartMonth,
          createdAt: now,
          updatedAt: now,
        });
      }

      tx.set(usersCollection().doc(createdUid!), {
        uid: createdUid!,
        email: normalizedEmail,
        displayName: input.fullName,
        role: "student",
        instituteId: institute.id,
        studentId,
        permissions: [],
        disabled: false,
        mustChangePassword: true,
        createdAt: now,
        updatedAt: now,
      });

      tx.set(loginMappingsCollection().doc(`student_${studentCode}`), {
        identifier: studentCode,
        portal: "student",
        uid: createdUid!,
        authEmail: normalizedEmail,
        instituteId: institute.id,
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      tx.update(opRef, {
        status: "completed",
        updatedAt: now,
      });

      return txRecord;
    });

    await recordAuditLog({
      action: "STUDENT_ADMITTED",
      actorUid: actor.uid,
      actorRole: actor.role,
      instituteId: institute.id,
      targetId: studentId,
      metadata: {
        studentCode,
        admissionFeePaise,
        balanceAfterPaise: debitTx.balanceAfterPaise,
      },
    });

    // Send automatic Welcome Popup Notification with course, fee & due-date details
    const { sendInstitutePopupMessage } = await import("./popup-messages.service");
    const courseLabel = admittedCourse?.name ?? input.courseName;
    const batchLabel = certificateOnly
      ? ""
      : ` (${admittedBatch?.name ?? input.batchName})`;
    const durationLabel = admittedCourse?.duration ? `, ${admittedCourse.duration}` : "";
    const feeSummary = admittedCourse
      ? ` Total Course Fee: ₹${(admittedCourse.feePaise / 100).toFixed(0)}${
          admittedCourse.monthlyFeePaise
            ? ` (₹${(admittedCourse.monthlyFeePaise / 100).toFixed(0)}/month for ${
                admittedCourse.durationMonths ?? admittedCourse.duration
              })`
            : ""
        }.`
      : "";
    await sendInstitutePopupMessage(actor, {
      targetType: "student",
      studentId,
      category: "announcement",
      title: `Welcome to ${institute.name}, ${input.fullName.trim()}!`,
      message: certificateOnly
        ? `Your certificate-only admission for ${courseLabel} is confirmed. Certificate fee: ₹${((input.certificateFeePaise ?? 0) / 100).toFixed(2)}.`
        : `Your admission is confirmed for ${courseLabel}${batchLabel}${durationLabel}.${feeSummary} Monthly installments are due by the 10th of each month.`,
      ctaLabel: "View Your Details",
      ctaHref: "/student/fees",
    }).catch(() => undefined);

    if (
      input.sessionFromDate &&
      input.sessionToDate &&
      input.sessionToDate <= input.sessionFromDate
    ) {
      throw new AuthError(
        400,
        "INVALID_SESSION_DATES",
        "Session To Date must be after Session From Date."
      );
    }

    const { createStudentActivationToken } = await import("./student-activation.service");
    const activationTokenRes = await createStudentActivationToken({
      studentId,
      instituteId: institute.id,
      authUid: createdUid,
      studentCode,
      studentName: input.fullName.trim(),
      expiryHours: institute.pricing.activationTokenExpiryHours ?? 24,
    }).catch(() => null);
    const activationUrl = activationTokenRes
      ? `/student/activate?token=${encodeURIComponent(activationTokenRes.rawToken)}`
      : null;

    return {
      student: studentRecord,
      credentials: {
        studentCode,
        loginEmail: normalizedEmail,
        temporaryPassword,
        activationUrl,
      },
      walletBalancePaise: debitTx.balanceAfterPaise,
    };
  } catch (error) {
    let reconciled = false;
    if (createdUid) {
      await auth
        .deleteUser(createdUid)
        .then(() => {
          reconciled = true;
        })
        .catch(() => undefined);
    }
    const reason = error instanceof Error ? error.message : "Admission failed";
    await opRef
      .update({
        status: reconciled ? "reconciled" : "failed",
        failureReason: reason,
        updatedAt: new Date().toISOString(),
      })
      .catch(() => undefined);

    await recordAuditLog({
      action: "STUDENT_ADMISSION_FAILED",
      actorUid: actor.uid,
      actorRole: actor.role,
      instituteId: institute.id,
      targetId: studentId,
      metadata: { reason, reconciled },
    }).catch(() => undefined);

    throw error;
  }
}

export async function updateStudentProfile(
  actor: SessionUser,
  studentId: string,
  input: UpdateStudentInput
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }

  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();
  const studentRef = studentsCollection().doc(studentId);
  const instRef = institutesCollection().doc(institute.id);

  let chargedPaise = 0;
  let chargeableChanges: Array<{
    field: string;
    before: string | null;
    after: string | null;
  }> = [];

  const feePlansCol = db.collection("student_fee_plans");
  const feePlansQuery = feePlansCol
    .where("instituteId", "==", institute.id)
    .where("studentId", "==", studentId);

  const updated = await db.runTransaction(async (tx) => {
    chargedPaise = 0;
    const [studentSnap, instSnap] = await Promise.all([
      tx.get(studentRef),
      tx.get(instRef),
    ]);
    const existing = studentSnap.data();
    const latestInst = instSnap.data();

    if (!studentSnap.exists || !existing || existing.instituteId !== institute.id) {
      throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
    }
    if (!instSnap.exists || !latestInst || latestInst.status !== "active") {
      throw new AuthError(423, "INSTITUTE_SUSPENDED", "Institute is not active.");
    }
    if (existing.studentType !== "certificate_only" && !input.batchName) {
      throw new AuthError(400, "BATCH_REQUIRED", "Batch name is required.");
    }
    if (
      existing.studentType === "certificate_only" &&
      (input.batchId || input.batchName)
    ) {
      throw new AuthError(
        400,
        "CERTIFICATE_ONLY_BATCH",
        "Change the student type before assigning a batch."
      );
    }

    const nextSessionFromDate =
      input.sessionFromDate !== undefined
        ? input.sessionFromDate
        : (existing.sessionFromDate ?? "");
    const nextSessionToDate =
      input.sessionToDate !== undefined
        ? input.sessionToDate
        : (existing.sessionToDate ?? "");
    if (
      nextSessionFromDate &&
      nextSessionToDate &&
      nextSessionToDate <= nextSessionFromDate
    ) {
      throw new AuthError(
        400,
        "INVALID_SESSION_DATES",
        "Session To Date must be after Session From Date."
      );
    }

    const requestedMonth = input.feeStartMonth;
    const sessionDateChanged = nextSessionFromDate !== (existing.sessionFromDate ?? "");
    const feePlansSnap =
      requestedMonth || (sessionDateChanged && !existing.feeStartMonth)
        ? await tx.get(feePlansQuery)
        : null;
    const scheduleChanges = [];
    if (requestedMonth) {
      for (const doc of feePlansSnap?.docs ?? []) {
        const plan = doc.data() as StudentFeePlanRecord;
        if (
          requestedMonth ===
          resolveFeeStartMonth(plan.feeStartMonth, plan.startDate, plan.createdAt)
        )
          continue;

        const { conflicts, changes } = rescheduleFeePlan(plan, requestedMonth);
        if (conflicts && input.confirmFeeStartMonthChange !== true) {
          throw new AuthError(
            409,
            "FEE_START_MONTH_CONFIRMATION_REQUIRED",
            "This change affects installments that already have payments or credits. Confirm to keep their original dates and reschedule the unpaid installments."
          );
        }
        scheduleChanges.push({ ref: doc.ref, changes });
      }
    }
    const legacyPlan = feePlansSnap?.docs[0]?.data();
    const feeStartMonth =
      requestedMonth ||
      existing.feeStartMonth ||
      (sessionDateChanged
        ? resolveFeeStartMonth(
            legacyPlan?.feeStartMonth,
            legacyPlan?.startDate,
            legacyPlan?.createdAt,
            existing.sessionFromDate,
            existing.admissionDate,
            existing.createdAt
          )
        : "");

    chargeableChanges = detectChargeableProfileChanges(existing, input);
    const isEditChargeEnabled =
      latestInst.pricing.chargeForStudentEditing ??
      latestInst.pricing.profileUpdateFeePaise > 0;
    const feePaise = isEditChargeEnabled ? latestInst.pricing.profileUpdateFeePaise : 0;

    if (chargeableChanges.length > 0 && feePaise > 0) {
      if (input.confirmCharge === false) {
        throw new AuthError(
          409,
          "CHARGE_CONFIRMATION_REQUIRED",
          `Updating ${chargeableChanges.map((c) => c.field).join(", ")} incurs a ₹${(feePaise / 100).toFixed(2)} fee.`
        );
      }
      chargedPaise = feePaise;
      applyWalletDebitInTransaction(tx, latestInst, {
        instituteId: institute.id,
        amountPaise: feePaise,
        reason: "student_profile_update",
        ledgerType: "profile_edit_debit",
        referenceId: studentId,
        actorUid: actor.uid,
        note: `Profile update fee (${chargeableChanges.map((c) => c.field).join(", ")}) for ${existing.studentCode}`,
        metadata: {
          changedFields: chargeableChanges.map((c) => c.field).join(","),
        },
      });
    }

    const nowIso = new Date().toISOString();
    const nextRecord: StudentRecord = {
      ...existing,
      fullName: input.fullName,
      phone: input.phone,
      guardianName: input.guardianName ?? existing.guardianName ?? "",
      motherName: input.motherName ?? existing.motherName ?? "",
      guardianPhone: input.guardianPhone ?? existing.guardianPhone ?? "",
      dob: input.dob ?? existing.dob ?? "",
      ...(input.gender !== undefined
        ? { gender: input.gender }
        : existing.gender
          ? { gender: existing.gender }
          : {}),
      sessionFromDate: nextSessionFromDate,
      ...(feeStartMonth ? { feeStartMonth } : {}),
      sessionToDate: nextSessionToDate,
      qualification: input.qualification ?? existing.qualification ?? "",
      idProofType: input.idProofType ?? existing.idProofType ?? "",
      idProofNumber: input.idProofNumber ?? existing.idProofNumber ?? "",
      address: input.address ?? existing.address ?? "",
      ...(input.photoDataUrl !== undefined
        ? { photoDataUrl: input.photoDataUrl, photoUrl: "" }
        : {}),
      courseId: input.courseId ?? existing.courseId ?? null,
      batchId: input.batchId ?? existing.batchId ?? null,
      courseName: input.courseName,
      batchName: input.batchName,
      updatedAt: nowIso,
    };
    tx.set(studentRef, nextRecord);

    for (const { ref, changes } of scheduleChanges) {
      tx.update(ref, { ...changes, updatedAt: nowIso });
    }

    return nextRecord;
  });

  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: studentId,
    metadata: {
      chargedPaise,
      changedFields: chargeableChanges.map((c) => c.field).join(",") || "non_chargeable",
    },
  });

  return updated;
}

export interface StudentStatusChangeInput {
  status:
    | "active"
    | "on_leave"
    | "dropped"
    | "completed"
    | "suspended"
    | "inactive"
    | "cancelled"
    | "disabled";
  effectiveDate?: string | undefined;
  effectiveTime?: string | undefined;
  reason?: string | undefined;
  remarks?: string | undefined;
  seatRetained?: boolean | undefined;
  leaveStartDate?: string | undefined;
  expectedReturnDate?: string | undefined;
  leaveFeePolicy?: "pause" | "continue" | undefined;
  completionDate?: string | undefined;
  portalAccessDisabled?: boolean | undefined;
  feeAction?: "pause" | "stop" | "continue" | undefined;
}

export async function setStudentStatus(
  actor: SessionUser,
  studentId: string,
  input: "active" | "disabled" | StudentStatusChangeInput
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }

  const normalized: StudentStatusChangeInput =
    typeof input === "string" ? { status: input } : input;
  const nextStatus = normalized.status;
  const meta = STUDENT_STATUS_META[nextStatus];

  const student = await getInstituteStudentById(actor, studentId);
  const transition = validateStatusTransition(student.status, nextStatus);
  if (!transition.valid) {
    throw new AuthError(
      400,
      "INVALID_TRANSITION",
      transition.message ?? "Invalid status transition."
    );
  }

  const isNonActive = nextStatus !== "active";
  if (
    meta.requiresReason &&
    typeof input !== "string" &&
    (!normalized.reason || normalized.reason.trim().length < 3)
  ) {
    throw new AuthError(
      400,
      "REASON_REQUIRED",
      "A reason (at least 3 characters) is required for status change."
    );
  }

  if (
    nextStatus === "on_leave" &&
    normalized.leaveStartDate &&
    normalized.expectedReturnDate
  ) {
    if (normalized.expectedReturnDate < normalized.leaveStartDate) {
      throw new AuthError(
        400,
        "INVALID_LEAVE_DATES",
        "Expected return date cannot be earlier than leave start date."
      );
    }
  }

  const auth = getAdminAuth();
  const db = getAdminFirestore();
  const now = new Date().toISOString();
  const effectiveDate = normalized.effectiveDate || now.slice(0, 10);
  const effectiveTime = normalized.effectiveTime || now.slice(11, 16);
  const effectiveDateTime = `${effectiveDate}T${effectiveTime}:00`;

  const portalDisabled =
    typeof normalized.portalAccessDisabled === "boolean"
      ? normalized.portalAccessDisabled
      : meta.restrictsPortalByDefault;

  const seatRetained =
    nextStatus === "active"
      ? true
      : nextStatus === "suspended" || nextStatus === "on_leave"
        ? normalized.seatRetained !== false
        : false;

  const feePaused =
    normalized.feeAction !== undefined
      ? normalized.feeAction !== "continue"
      : nextStatus === "on_leave" && normalized.leaveFeePolicy === "continue"
        ? false
        : meta.stopsFutureFeesByDefault;

  const leaveStartDate =
    nextStatus === "on_leave" ? normalized.leaveStartDate || effectiveDate : null;
  const expectedReturnDate =
    nextStatus === "on_leave" ? normalized.expectedReturnDate || null : null;
  const leaveFeePolicy =
    nextStatus === "on_leave" ? (normalized.leaveFeePolicy ?? "pause") : null;
  const completionDate =
    nextStatus === "completed"
      ? normalized.completionDate || effectiveDate
      : (student.completionDate ?? null);

  const historyId = generateId("SSH");
  const historyRecord = {
    id: historyId,
    instituteId: student.instituteId,
    studentId,
    studentCode: student.studentCode,
    studentName: student.fullName,
    previousStatus: student.status,
    newStatus: nextStatus,
    effectiveDate,
    effectiveTime,
    reason: normalized.reason?.trim() || "Status updated",
    remarks: normalized.remarks?.trim() || null,
    seatRetained,
    leaveStartDate,
    expectedReturnDate,
    leaveFeePolicy,
    completionDate: nextStatus === "completed" ? completionDate : null,
    portalAccessDisabled: portalDisabled,
    feePaused,
    changedByUid: actor.uid,
    changedByName: actor.email || actor.uid,
    changedAt: now,
  };

  const studentPatch: Partial<StudentRecord> = {
    status: nextStatus as StudentRecord["status"],
    feePaused,
    feePausedAt: feePaused ? effectiveDateTime : null,
    seatRetained,
    portalAccessEnabled: !portalDisabled,
    statusReason: historyRecord.reason,
    statusRemarks: historyRecord.remarks,
    statusEffectiveDate: effectiveDate,
    leaveStartDate,
    expectedReturnDate,
    leaveFeePolicy,
    completionDate,
    updatedAt: now,
  };

  await db.runTransaction(async (tx) => {
    const studentRef = studentsCollection().doc(studentId);
    const current = (await tx.get(studentRef)).data();
    if (
      !current ||
      current.instituteId !== student.instituteId ||
      current.updatedAt !== student.updatedAt ||
      current.status !== student.status ||
      current.batchId !== student.batchId
    ) {
      throw new AuthError(
        409,
        "STUDENT_CHANGED",
        "Student record changed. Refresh and try again."
      );
    }
    if (student.batchId) {
      const batchRef = db.collection("batches").doc(student.batchId);
      const currentBatch = (await tx.get(batchRef)).data() as BatchRecord | undefined;
      const willOccupy = isStudentOccupyingSeat(nextStatus, seatRetained);
      const takesSeat =
        willOccupy && !isStudentOccupyingSeat(student.status, student.seatRetained);
      if (
        takesSeat &&
        (!currentBatch ||
          currentBatch.instituteId !== student.instituteId ||
          currentBatch.status !== "active")
      ) {
        throw new AuthError(
          409,
          "BATCH_UNAVAILABLE",
          "The assigned batch is unavailable."
        );
      }
      if (currentBatch?.instituteId === student.instituteId) {
        const assigned = await tx.get(
          studentsCollection()
            .where("instituteId", "==", student.instituteId)
            .where("batchId", "==", student.batchId)
            .select("status", "seatRetained")
        );
        const occupied =
          assigned.docs.filter((doc) => {
            const member = doc.data();
            return (
              doc.id !== studentId &&
              isStudentOccupyingSeat(member.status, member.seatRetained)
            );
          }).length + Number(willOccupy);
        if (takesSeat && occupied > currentBatch.capacity) {
          throw new AuthError(409, "BATCH_FULL", "The assigned batch is full.");
        }
        tx.update(batchRef, { enrolledCount: occupied, updatedAt: now });
      }
    }
    tx.update(studentRef, studentPatch);
    tx.update(usersCollection().doc(student.uid), {
      disabled: portalDisabled,
      updatedAt: now,
    });
    tx.update(loginMappingsCollection().doc(`student_${student.studentCode}`), {
      active: !portalDisabled,
      updatedAt: now,
    });
    tx.set(db.collection("studentStatusHistory").doc(historyId), historyRecord);
  });

  await auth.updateUser(student.uid, { disabled: portalDisabled });
  if (portalDisabled) await auth.revokeRefreshTokens(student.uid);

  await recordAuditLog({
    action: "STUDENT_STATUS_CHANGED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: studentId,
    metadata: {
      previousStatus: student.status,
      newStatus: nextStatus,
      effectiveDate,
      effectiveTime,
      reason: historyRecord.reason,
      remarks: historyRecord.remarks,
      seatRetained,
      feePaused,
      portalAccessDisabled: portalDisabled,
      leaveStartDate,
      expectedReturnDate,
      completionDate: nextStatus === "completed" ? completionDate : null,
      isNonActive,
    },
  });

  return { ...student, ...studentPatch, updatedAt: now };
}

export async function listStudentStatusHistory(actor: SessionUser, studentId: string) {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const student = await getInstituteStudentById(actor, studentId);
  const snap = await getAdminFirestore()
    .collection("studentStatusHistory")
    .where("instituteId", "==", student.instituteId)
    .where("studentId", "==", studentId)
    .get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => String(b.changedAt ?? "").localeCompare(String(a.changedAt ?? "")));
}

export async function resetStudentPassword(
  actor: SessionUser,
  studentId: string
): Promise<{ studentCode: string; temporaryPassword: string }> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }

  const student = await getInstituteStudentById(actor, studentId);
  const temporaryPassword = generateTemporaryPassword(10);
  const auth = getAdminAuth();

  await auth.updateUser(student.uid, {
    password: temporaryPassword,
    disabled: false,
  });
  await auth.setCustomUserClaims(student.uid, {
    role: "student",
    instituteId: student.instituteId,
    studentId: student.id,
    permissions: [],
    mustChangePassword: true,
  });
  await auth.revokeRefreshTokens(student.uid);

  const now = new Date().toISOString();
  const db = getAdminFirestore();
  const batch = db.batch();
  batch.update(studentsCollection().doc(student.id), {
    mustChangePassword: true,
    updatedAt: now,
  });
  batch.update(usersCollection().doc(student.uid), {
    mustChangePassword: true,
    updatedAt: now,
  });
  await batch.commit();

  await recordAuditLog({
    action: "STUDENT_ACCESS_RESET",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: student.id,
  });

  return {
    studentCode: student.studentCode,
    temporaryPassword,
  };
}

export async function deleteStudent(
  actor: SessionUser,
  studentId: string,
  reason = "Deleted by institute administrator"
): Promise<{ deleted: true; studentCode: string }> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }

  const student = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();
  const auth = getAdminAuth();
  const now = new Date().toISOString();

  if (student.uid) {
    await auth.updateUser(student.uid, { disabled: true }).catch(() => undefined);
    await auth.revokeRefreshTokens(student.uid).catch(() => undefined);
  }

  const batch = db.batch();
  batch.update(studentsCollection().doc(student.id), {
    status: "deleted",
    deletedAt: now,
    deletedBy: actor.uid,
    deletionReason: reason.trim() || "Deleted by administrator",
    updatedAt: now,
  });
  if (student.uid) {
    batch.update(usersCollection().doc(student.uid), {
      status: "disabled",
      updatedAt: now,
    });
  }
  await batch.commit();

  if (student.batchId && student.status !== "deleted") {
    const batchRef = db.collection("batches").doc(student.batchId);
    const batchSnap = await batchRef.get().catch(() => null);
    if (batchSnap?.exists) {
      const count = Number(batchSnap.data()?.enrolledCount ?? 0);
      if (count > 0) {
        await batchRef.update({ enrolledCount: count - 1 }).catch(() => undefined);
      }
    }
  }

  await recordAuditLog({
    action: "STUDENT_DELETED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: student.id,
    metadata: {
      studentCode: student.studentCode,
      fullName: student.fullName,
      reason: reason.trim(),
    },
  });

  return { deleted: true, studentCode: student.studentCode };
}

export async function restoreStudent(
  actor: SessionUser,
  studentId: string
): Promise<StudentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  }

  const student = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();
  const auth = getAdminAuth();
  const now = new Date().toISOString();

  if (student.uid) {
    await auth.updateUser(student.uid, { disabled: false }).catch(() => undefined);
  }

  const batch = db.batch();
  batch.update(studentsCollection().doc(student.id), {
    status: "active",
    deletedAt: null,
    deletedBy: null,
    deletionReason: null,
    updatedAt: now,
  });
  if (student.uid) {
    batch.update(usersCollection().doc(student.uid), {
      status: "active",
      updatedAt: now,
    });
  }
  await batch.commit();

  await recordAuditLog({
    action: "STUDENT_RESTORED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: student.instituteId,
    targetId: student.id,
    metadata: { studentCode: student.studentCode, fullName: student.fullName },
  });

  return {
    ...student,
    status: "active",
    deletedAt: null,
    deletedBy: null,
    deletionReason: null,
    updatedAt: now,
  };
}

export async function getInstituteStudentInsights(actor: SessionUser, studentId: string) {
  const student = await getInstituteStudentById(actor, studentId);
  const db = getAdminFirestore();

  const scoped = (collection: string) =>
    db
      .collection(collection)
      .where("studentId", "==", student.id)
      .where("instituteId", "==", student.instituteId)
      .get();
  const fees = hasStaffPermission(actor, "fees:read");
  const exams = hasStaffPermission(actor, "exams:read");
  const [
    plansSnap,
    paymentsSnap,
    refundsSnap,
    attendanceSnap,
    marksheetsSnap,
    certificatesSnap,
  ] = await Promise.all([
    fees ? scoped("student_fee_plans") : null,
    fees ? scoped("fee_payments") : null,
    fees ? scoped("fee_refunds") : null,
    hasStaffPermission(actor, "attendance:read") ? scoped("attendance_records") : null,
    exams ? scoped("marksheets") : null,
    hasStaffPermission(actor, "certificates:read") ? scoped("certificates") : null,
  ]);

  const { computeMonthlyDueBreakdown } = await import("@/lib/finance/monthly-dues");
  const { isPostedFeePayment, reconcileFeePlansWithPayments } =
    await import("@/lib/utils/fee-reconciliation");
  const payments = (paymentsSnap?.docs ?? []).map(
    (d) => d.data() as import("@/types/academic").FeePaymentRecord
  );
  const { reconciledPlans } = reconcileFeePlansWithPayments(
    (plansSnap?.docs ?? []).map(
      (d) => d.data() as import("@/types/academic").StudentFeePlanRecord
    ),
    payments,
    (refundsSnap?.docs ?? []).map((d) => d.data())
  );
  const feePlan = reconciledPlans[0] ?? null;
  const feeBreakdown = feePlan ? computeMonthlyDueBreakdown(feePlan) : null;

  const recentPayments = payments
    .filter(isPostedFeePayment)
    .sort((a, b) => (b.paidAt || b.createdAt).localeCompare(a.paidAt || a.createdAt))
    .slice(0, 10);

  const attendanceRecords = (attendanceSnap?.docs ?? [])
    .map((d) => d.data() as import("@/types/academic").AttendanceRecord)
    .filter((a) => a.instituteId === student.instituteId)
    .sort((a, b) => b.date.localeCompare(a.date));

  const attendanceSettings = await getAttendanceSettingsByInstituteId(
    student.instituteId
  );
  const attTotals = summarizeAttendanceRecords(attendanceRecords, attendanceSettings);
  const presentDays = attTotals.present;
  const absentDays = attTotals.absent;
  const leaveDays = attTotals.leave;
  const lateDays = attTotals.late;
  const totalDays = attTotals.totalMarked;
  const percentage = attTotals.percentage ?? 0;

  return {
    student,
    feePlan,
    feeBreakdown,
    recentPayments,
    attendanceSummary: {
      totalDays,
      presentDays,
      absentDays,
      leaveDays,
      lateDays,
      percentage,
    },
    recentAttendance: attendanceRecords.slice(0, 15),
    marksheets: (marksheetsSnap?.docs ?? [])
      .map(
        (doc) =>
          ({
            ...doc.data(),
            id: doc.id,
          }) as import("@/types/academic").StudentMarksheetRecord
      )
      .filter((record) => record.published && !record.revoked)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10),
    certificates: (certificatesSnap?.docs ?? [])
      .map(
        (doc) =>
          ({ ...doc.data(), id: doc.id }) as import("@/types/academic").CertificateRecord
      )
      .filter((record) => record.status === "issued")
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
      .slice(0, 10),
  };
}

export async function listStudentProfileNotes(
  actor: SessionUser,
  student: StudentRecord
) {
  const authorized = await getInstituteStudentById(actor, student.id);
  const snapshot = await studentsCollection()
    .doc(authorized.id)
    .collection("profile_notes")
    .orderBy("createdAt", "desc")
    .limit(30)
    .get();
  return snapshot.docs.flatMap((doc) => {
    const note = doc.data();
    return note.instituteId === authorized.instituteId
      ? [
          {
            id: doc.id,
            text: String(note.text ?? ""),
            createdAt: String(note.createdAt ?? ""),
            followUpDate:
              typeof note.followUpDate === "string" ? note.followUpDate : null,
            priority: (typeof note.priority === "string" ? note.priority : "normal") as
              "low" | "normal" | "high" | "urgent",
            assignedStaffUid:
              typeof note.assignedStaffUid === "string" ? note.assignedStaffUid : null,
            assignedStaffName:
              typeof note.assignedStaffName === "string" ? note.assignedStaffName : null,
            status: (note.status === "completed" ? "completed" : "pending") as
              "pending" | "completed",
            completedAt: typeof note.completedAt === "string" ? note.completedAt : null,
          },
        ]
      : [];
  });
}

export async function addStudentProfileNote(
  actor: SessionUser,
  id: string,
  text: string,
  followUpDate: string | null,
  options?: {
    priority?: "low" | "normal" | "high" | "urgent";
    assignedStaffUid?: string | null;
    assignedStaffName?: string | null;
  }
) {
  if (!hasStaffPermission(actor, "students:write"))
    throw new AuthError(403, "FORBIDDEN", "Missing students:write permission.");
  const student = await getInstituteStudentById(actor, id);
  const ref = studentsCollection().doc(student.id).collection("profile_notes").doc();
  await getAdminFirestore().runTransaction(async (tx) => {
    const current = (await tx.get(studentsCollection().doc(student.id))).data();
    if (
      !current ||
      current.instituteId !== student.instituteId ||
      current.status === "deleted"
    )
      throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
    tx.create(ref, {
      text,
      followUpDate,
      priority: options?.priority ?? "normal",
      assignedStaffUid: options?.assignedStaffUid ?? null,
      assignedStaffName: options?.assignedStaffName ?? null,
      status: "pending",
      completedAt: null,
      instituteId: student.instituteId,
      createdAt: new Date().toISOString(),
      actorUid: actor.uid,
    });
    await recordAuditLog(
      {
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: student.instituteId,
        targetId: student.id,
        metadata: { studentProfileNoteId: ref.id },
      },
      tx
    );
  });
}
