import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  feeReceiptsCollection,
  institutesCollection,
  studentsCollection,
} from "@/lib/firebase/firestore";
import { AuthError } from "@/lib/security/session";
import { reconcileFeePlansWithPayments } from "@/lib/utils/fee-reconciliation";
import { summarizeAttendanceRecords } from "@/lib/attendance/helpers";
import { getAttendanceSettingsByInstituteId } from "./attendance.service";
import { listStudentOwnCertificates } from "./certificate.service";
import type { SessionUser } from "@/types/auth";
import type {
  AttendanceRecord,
  BatchRecord,
  CourseRecord,
  ExaminationRecord,
  FeePaymentRecord,
  StudentFeePlanRecord,
  StudentMarksheetRecord,
} from "@/types/academic";
import type { CommunicationLogRecord } from "./institute-ops.service";

async function resolveVerifiedStudentContext(actor: SessionUser) {
  if (actor.role !== "student" || !actor.studentId || !actor.instituteId) {
    throw new AuthError(403, "FORBIDDEN", "Student authentication required.");
  }

  const [studentSnap, instSnap] = await Promise.all([
    studentsCollection().doc(actor.studentId).get(),
    institutesCollection().doc(actor.instituteId).get(),
  ]);

  const student = studentSnap.data();
  const institute = instSnap.data();

  if (!instSnap.exists || !institute) {
    throw new AuthError(403, "INSTITUTE_NOT_FOUND", "Institute not found.");
  }
  if (institute.status !== "active") {
    throw new AuthError(423, "INSTITUTE_SUSPENDED", "Institute is suspended.");
  }
  if (!studentSnap.exists || !student || student.instituteId !== actor.instituteId) {
    throw new AuthError(403, "STUDENT_NOT_FOUND", "Student record not found.");
  }
  if (student.status !== "active") {
    throw new AuthError(403, "STUDENT_DISABLED", "Student account is disabled.");
  }

  return { student, institute };
}

export async function getStudentPortalContext(actor: SessionUser) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();

  const [commSnap, studentNotifsSnap, readsSnap] = await Promise.all([
    db
      .collection("communication_logs")
      .where("instituteId", "==", institute.id)
      .where("channel", "==", "in_app")
      .get(),
    db.collection("notifications").where("studentId", "==", student.id).get(),
    db
      .collection("student_notification_reads")
      .where("studentId", "==", student.id)
      .get(),
  ]);

  const readIds = new Set(readsSnap.docs.map((d) => String(d.data().notificationId)));
  const unreadComm = commSnap.docs.filter((d) => !readIds.has(d.id)).length;
  const unreadDirect = studentNotifsSnap.docs.filter((d) => !readIds.has(d.id)).length;
  const unreadNotificationsCount = unreadComm + unreadDirect;

  return { student, institute, unreadNotificationsCount };
}

export async function getStudentDashboardData(actor: SessionUser) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();
  const today = new Date().toISOString().slice(0, 10);

  const [
    attendanceSnap,
    examsSnap,
    marksheetsSnap,
    certificates,
    feePlansSnap,
    feePaymentsSnap,
    feeRefundsSnap,
    notificationsData,
  ] = await Promise.all([
    db.collection("attendance_records").where("studentId", "==", student.id).get(),
    db.collection("examinations").where("instituteId", "==", institute.id).get(),
    db.collection("marksheets").where("studentId", "==", student.id).get(),
    listStudentOwnCertificates(student.id, institute.id),
    db.collection("student_fee_plans").where("studentId", "==", student.id).get(),
    db.collection("fee_payments").where("studentId", "==", student.id).get(),
    db.collection("fee_refunds").where("studentId", "==", student.id).get(),
    getStudentNotifications(actor),
  ]);

  const attendance = attendanceSnap.docs
    .map((d) => d.data() as AttendanceRecord)
    .filter((a) => a.instituteId === institute.id);
  const presentCount = attendance.filter((a) => a.status === "present").length;
  const attendancePct =
    attendance.length > 0 ? Math.round((presentCount / attendance.length) * 100) : null;

  const upcomingExams = examsSnap.docs
    .map((d) => d.data() as ExaminationRecord)
    .filter((e) => e.examDate >= today && e.status !== "completed")
    .sort((a, b) => a.examDate.localeCompare(b.examDate))
    .slice(0, 5);

  const publishedResults = marksheetsSnap.docs
    .map((d) => d.data() as StudentMarksheetRecord)
    .filter((m) => m.instituteId === institute.id && m.published)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  const rawFeePlans = feePlansSnap.docs
    .map((d) => d.data() as StudentFeePlanRecord)
    .filter((p) => p.instituteId === institute.id);
  const feePayments = feePaymentsSnap.docs
    .map((d) => d.data() as FeePaymentRecord)
    .filter((p) => p.instituteId === institute.id);
  const feeRefunds = feeRefundsSnap.docs
    .map(
      (d) =>
        d.data() as {
          instituteId?: string;
          feePlanId?: string;
          amountPaise?: number;
          status?: string;
        }
    )
    .filter((r) => r.instituteId === institute.id);

  const {
    reconciledPlans: feePlans,
    totalCollectedPaise: paidFeePaise,
    totalPendingPaise: pendingFeePaise,
  } = reconcileFeePlansWithPayments(rawFeePlans, feePayments, feeRefunds);
  const totalFeePaise = feePlans.reduce((s, p) => s + p.totalFeePaise, 0);

  return {
    student,
    institute,
    attendancePct,
    attendanceTotalDays: attendance.length,
    upcomingExams,
    publishedResults,
    certificates,
    certificateCount: certificates.filter((c) => c.status === "issued").length,
    feeSummary: { totalFeePaise, paidFeePaise, pendingFeePaise },
    recentNotifications: notificationsData.slice(0, 4),
  };
}

export async function getStudentCourseAndBatch(actor: SessionUser) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();

  const [coursesSnap, batchesSnap] = await Promise.all([
    db.collection("courses").where("instituteId", "==", institute.id).get(),
    db.collection("batches").where("instituteId", "==", institute.id).get(),
  ]);

  const courses = coursesSnap.docs.map((d) => d.data() as CourseRecord);
  const batches = batchesSnap.docs.map((d) => d.data() as BatchRecord);

  const course =
    courses.find((c) => c.id === student.courseId || c.name === student.courseName) ??
    null;
  const batch =
    batches.find((b) => b.id === student.batchId || b.name === student.batchName) ?? null;

  return { student, institute, course, batch };
}

export async function getStudentAttendanceData(actor: SessionUser, month?: string) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();
  const snap = await db
    .collection("attendance_records")
    .where("studentId", "==", student.id)
    .get();

  let records = snap.docs
    .map((d) => d.data() as AttendanceRecord)
    .filter((r) => r.instituteId === institute.id)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 200);

  if (month) {
    records = records.filter((r) => r.date.startsWith(month));
  }

  const attendanceSettings = await getAttendanceSettingsByInstituteId(institute.id);
  const attSummary = summarizeAttendanceRecords(records, attendanceSettings);

  return {
    records,
    summary: {
      total: attSummary.totalMarked,
      present: attSummary.present,
      absent: attSummary.absent,
      leave: attSummary.leave,
      late: attSummary.late,
      percentage: attSummary.percentage ?? 0,
    },
  };
}

export async function getStudentExamsAndResults(actor: SessionUser) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();

  const [examsSnap, marksheetsSnap] = await Promise.all([
    db.collection("examinations").where("instituteId", "==", institute.id).get(),
    db.collection("marksheets").where("studentId", "==", student.id).get(),
  ]);

  const exams = (examsSnap.docs.map((d) => d.data()) as ExaminationRecord[]).sort(
    (a, b) => b.examDate.localeCompare(a.examDate)
  );
  // Students can ONLY see results after publication
  const publishedMarksheets = marksheetsSnap.docs
    .map((d) => d.data() as StudentMarksheetRecord)
    .filter((m) => m.instituteId === institute.id && m.published)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { student, institute, exams, publishedMarksheets };
}

export async function getStudentFeesAndPayments(actor: SessionUser) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();

  const [plansSnap, paymentsSnap, refundsSnap] = await Promise.all([
    db.collection("student_fee_plans").where("studentId", "==", student.id).get(),
    db.collection("fee_payments").where("studentId", "==", student.id).get(),
    db.collection("fee_refunds").where("studentId", "==", student.id).get(),
  ]);

  const rawPlans = plansSnap.docs
    .map((d) => d.data() as StudentFeePlanRecord)
    .filter((p) => p.instituteId === institute.id);
  const payments = paymentsSnap.docs
    .map((d) => d.data() as FeePaymentRecord)
    .filter((p) => p.instituteId === institute.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const refunds = refundsSnap.docs
    .map(
      (d) =>
        d.data() as {
          instituteId?: string;
          feePlanId?: string;
          amountPaise?: number;
          status?: string;
        }
    )
    .filter((r) => r.instituteId === institute.id);

  const { reconciledPlans: plans } = reconcileFeePlansWithPayments(
    rawPlans,
    payments,
    refunds
  );

  return { plans, payments };
}

export async function getStudentReceipts(actor: SessionUser) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const receiptsSnap = await feeReceiptsCollection()
    .where("studentId", "==", student.id)
    .get();

  const receipts = receiptsSnap.docs
    .map((d) => d.data())
    .filter((r) => r.instituteId === institute.id && r.studentId === student.id)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

  return { student, institute, receipts };
}

export async function getStudentNotifications(actor: SessionUser) {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();

  const [commSnap, directSnap, readsSnap] = await Promise.all([
    db.collection("communication_logs").where("instituteId", "==", institute.id).get(),
    db.collection("notifications").where("studentId", "==", student.id).get(),
    db
      .collection("student_notification_reads")
      .where("studentId", "==", student.id)
      .get(),
  ]);

  const readIds = new Set(readsSnap.docs.map((d) => String(d.data().notificationId)));

  const commNotifs = commSnap.docs
    .map((d) => d.data() as CommunicationLogRecord)
    .filter((data) => data.channel === "in_app")
    .map((data) => ({
      ...data,
      read: readIds.has(data.id),
    }));

  const directNotifs = directSnap.docs
    .map((d) => {
      const data = d.data() as {
        id: string;
        instituteId: string;
        title: string;
        message: string;
        createdAt: string;
      };
      return {
        id: data.id,
        instituteId: data.instituteId,
        channel: "in_app" as const,
        audience: "student" as const,
        category: "announcement" as const,
        title: data.title,
        message: data.message,
        sentByUid: "system",
        createdAt: data.createdAt,
        read: readIds.has(data.id),
      };
    })
    .filter((n) => n.instituteId === institute.id);

  return [...directNotifs, ...commNotifs]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50);
}

export async function markStudentNotificationRead(
  actor: SessionUser,
  notificationId: string
): Promise<void> {
  const { student, institute } = await resolveVerifiedStudentContext(actor);
  const db = getAdminFirestore();
  const docId = `${student.id}_${notificationId}`;
  await db.collection("student_notification_reads").doc(docId).set({
    id: docId,
    studentId: student.id,
    instituteId: institute.id,
    notificationId,
    readAt: new Date().toISOString(),
  });
}
