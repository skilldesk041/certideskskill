import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  isPostedFeePayment,
  reconcileFeePlansWithPayments,
} from "@/lib/utils/fee-reconciliation";
import type { FeePaymentRecord, StudentFeePlanRecord } from "@/types/academic";
import { computeMonthlyDueBreakdown } from "@/lib/finance/monthly-dues";

export type DashboardDateRange = "month" | "7d" | "30d" | "90d" | "all";

const kolkataDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function dashboardDate(value: Date | string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? kolkataDate.format(date) : "";
}

export function dashboardStart(
  range: DashboardDateRange,
  now = new Date()
): string | null {
  if (range === "all") return null;
  if (range === "month") return dashboardDate(now).slice(0, 7) + "-01";
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  return dashboardDate(new Date(now.getTime() - (days - 1) * 86400000));
}

export async function getInstituteDashboardData(
  instituteId: string,
  range: DashboardDateRange = "30d",
  overview?: { inquiries: boolean; marksheets: boolean }
) {
  const db = getAdminFirestore();
  const now = new Date();
  const cutoff = dashboardStart(range, now);
  const today = dashboardDate(now);
  const currentMonthPrefix = today.slice(0, 7);

  const [
    studentsSnap,
    coursesSnap,
    batchesSnap,
    staffSnap,
    attendanceSnap,
    feePaymentsSnap,
    feePlansSnap,
    feeRefundsSnap,
    examsSnap,
    certificatesSnap,
    inquiriesSnap,
    marksheetsSnap,
  ] = await Promise.all([
    db.collection("students").where("instituteId", "==", instituteId).get(),
    db.collection("courses").where("instituteId", "==", instituteId).get(),
    db.collection("batches").where("instituteId", "==", instituteId).get(),
    db
      .collection("users")
      .where("instituteId", "==", instituteId)
      .where("role", "==", "staff")
      .get(),
    db
      .collection("attendance_records")
      .where("instituteId", "==", instituteId)
      .where("date", "==", today)
      .get(),
    db.collection("fee_payments").where("instituteId", "==", instituteId).get(),
    db.collection("student_fee_plans").where("instituteId", "==", instituteId).get(),
    db.collection("fee_refunds").where("instituteId", "==", instituteId).get(),
    db.collection("examinations").where("instituteId", "==", instituteId).get(),
    db.collection("certificates").where("instituteId", "==", instituteId).get(),
    overview?.inquiries
      ? db.collection("inquiries").where("instituteId", "==", instituteId).get()
      : null,
    overview?.marksheets
      ? db
          .collection("marksheets")
          .where("instituteId", "==", instituteId)
          .select("revoked")
          .get()
      : null,
  ]);

  const students = studentsSnap.docs
    .map((d) => ({ ...d.data(), id: d.id }) as Record<string, unknown>)
    .filter((student) => !student.deletedAt && student.status !== "deleted");
  const courses = coursesSnap.docs.map((d) => d.data() as Record<string, unknown>);
  const batches = batchesSnap.docs.map((d) => d.data() as Record<string, unknown>);
  const todayAttendance = attendanceSnap.docs.map(
    (d) => d.data() as Record<string, unknown>
  );
  const feePayments = feePaymentsSnap.docs.map((d) => d.data() as FeePaymentRecord);
  const rawFeePlans = feePlansSnap.docs.map((d) => d.data() as StudentFeePlanRecord);
  const feeRefunds = feeRefundsSnap.docs.map(
    (d) => d.data() as { feePlanId?: string; amountPaise?: number; status?: string }
  );
  const { reconciledPlans: feePlans, totalPendingPaise: pendingFeesPaise } =
    reconcileFeePlansWithPayments(rawFeePlans, feePayments, feeRefunds);

  const exams = examsSnap.docs.map((d) => d.data() as Record<string, unknown>);
  const certificates = certificatesSnap.docs.map(
    (d) => d.data() as Record<string, unknown>
  );

  const inRange = (date: unknown) => {
    const day = dashboardDate(String(date ?? ""));
    return Boolean(day && day <= today && (!cutoff || day >= cutoff));
  };
  const newAdmissions = students.filter((s) => inRange(s.createdAt));
  const posted = feePayments.filter(isPostedFeePayment);
  const periodPayments = posted.filter((payment) =>
    inRange(payment.paidAt || payment.createdAt)
  );
  const paymentMethods = new Map<string, number>();
  for (const payment of periodPayments) {
    const method = payment.paymentMode || "unspecified";
    paymentMethods.set(method, (paymentMethods.get(method) ?? 0) + payment.amountPaise);
  }
  const paidDay = (payment: FeePaymentRecord) =>
    dashboardDate(payment.paidAt || payment.createdAt);
  const total = (payments: FeePaymentRecord[]) =>
    payments.reduce((sum, payment) => sum + payment.amountPaise, 0);
  const duesByStudent = new Map<
    string,
    { due: number; overdue: number; pending: number }
  >();
  const duesDate = new Date(today + "T12:00:00Z");
  for (const plan of feePlans) {
    const breakdown = computeMonthlyDueBreakdown(plan, duesDate);
    const previous = duesByStudent.get(plan.studentId) ?? {
      due: 0,
      overdue: 0,
      pending: 0,
    };
    duesByStudent.set(plan.studentId, {
      due: previous.due + breakdown.dueThisMonthPaise,
      overdue: previous.overdue + breakdown.overduePaise,
      pending: previous.pending + Math.max(0, plan.pendingPaise),
    });
  }
  const dues = [...duesByStudent.values()];
  const courseCounts = new Map<string, number>();
  const activeCourseCounts = new Map<string, number>();
  for (const student of students) {
    const course = String(student.courseName || "Course unassigned");
    courseCounts.set(course, (courseCounts.get(course) ?? 0) + 1);
    if (student.status === "active") {
      activeCourseCounts.set(course, (activeCourseCounts.get(course) ?? 0) + 1);
    }
  }
  const sortedCourses = [...courseCounts.entries()].sort((a, b) => b[1] - a[1]);
  const monthlyTotals = new Map<string, number>();
  for (const payment of posted) {
    const day = paidDay(payment);
    if (!day || day > today) continue;
    const month = day.slice(0, 7);
    monthlyTotals.set(month, (monthlyTotals.get(month) ?? 0) + payment.amountPaise);
  }
  const trend = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(currentMonthPrefix + "-01T12:00:00Z");
    date.setUTCMonth(date.getUTCMonth() - 5 + index);
    const key = date.toISOString().slice(0, 7);
    return {
      key,
      label: date.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }),
      amount: monthlyTotals.get(key) ?? 0,
    };
  });
  const completed = (exam: Record<string, unknown>) =>
    exam.status === "completed" || exam.status === "published";

  const monthlyCollectionPaise = feePayments
    .filter(
      (p) =>
        isPostedFeePayment(p) &&
        String(p.paidAt ?? p.createdAt ?? "").startsWith(currentMonthPrefix)
    )
    .reduce((sum, p) => sum + Number(p.amountPaise ?? 0), 0);

  const presentToday = todayAttendance.filter((a) => a.status === "present").length;
  const absentToday = todayAttendance.filter((a) => a.status === "absent").length;
  const leaveToday = todayAttendance.filter((a) => a.status === "leave").length;

  const recentAdmissions = [...students]
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))
    .slice(0, 5)
    .map((s) => ({
      id: String(s.id ?? ""),
      studentCode: String(s.studentCode ?? ""),
      fullName: String(s.fullName ?? ""),
      courseName: String(s.courseName ?? ""),
      status: String(s.status ?? "active"),
      createdAt: String(s.createdAt ?? ""),
      feeStatus: (() => {
        const fee = duesByStudent.get(String(s.id));
        return !fee
          ? "No plan"
          : fee.overdue
            ? "Overdue"
            : fee.due
              ? "Due"
              : fee.pending
                ? "Upcoming"
                : "Paid";
      })(),
    }));

  const recentFeeTransactions = [...feePayments]
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))
    .slice(0, 5)
    .map((p) => ({
      id: String(p.id ?? ""),
      studentName: String(p.studentName ?? ""),
      receiptNo: String(p.receiptNo ?? ""),
      amountPaise: Number(p.amountPaise ?? 0),
      paymentMode: String(p.paymentMode ?? "cash"),
      createdAt: String(p.createdAt ?? ""),
    }));

  const pendingDuesList = feePlans
    .filter((p) => Number(p.pendingPaise ?? 0) > 0)
    .sort((a, b) => Number(b.pendingPaise ?? 0) - Number(a.pendingPaise ?? 0))
    .slice(0, 5)
    .map((p) => ({
      id: String(p.id ?? ""),
      studentName: String(p.studentName ?? ""),
      courseName: String(p.courseName ?? ""),
      pendingPaise: Number(p.pendingPaise ?? 0),
    }));

  const upcomingExams = exams
    .filter((e) => String(e.examDate ?? "") >= today && e.status !== "completed")
    .sort((a, b) => String(a.examDate ?? "").localeCompare(String(b.examDate ?? "")))
    .slice(0, 5)
    .map((e) => ({
      id: String(e.id ?? ""),
      title: String(e.title ?? ""),
      batchName: String(e.batchName ?? ""),
      examDate: String(e.examDate ?? ""),
    }));

  const recentCertificates = [...certificates]
    .sort((a, b) => String(b.issuedAt ?? "").localeCompare(String(a.issuedAt ?? "")))
    .slice(0, 5)
    .map((c) => ({
      id: String(c.id ?? ""),
      certificateNumber: String(c.certificateNumber ?? ""),
      studentName: String(c.studentName ?? ""),
      courseName: String(c.courseName ?? ""),
      status: String(c.status ?? "issued"),
    }));

  return {
    overview: {
      today,
      start: cutoff,
      trend,
      collected: total(periodPayments),
      paymentCount: periodPayments.length,
      paymentMethods: [...paymentMethods.entries()].sort((a, b) => b[1] - a[1]),
      due: dues.reduce((sum, item) => sum + item.due, 0),
      overdue: dues.reduce((sum, item) => sum + item.overdue, 0),
      pendingStudents: dues.filter((item) => item.due || item.overdue).length,
      defaulters: dues.filter((item) => item.overdue > 0).length,
      courses: sortedCourses.slice(0, 5).map(([label, count]) => ({ label, count })),
      activeCourses: [...activeCourseCounts].sort((a, b) => b[1] - a[1]),
      otherCourses: sortedCourses.slice(5).reduce((sum, [, count]) => sum + count, 0),
      activity: {
        admissions: students.filter(
          (item) => dashboardDate(String(item.createdAt ?? "")) === today
        ).length,
        fees: total(posted.filter((item) => paidDay(item) === today)),
        inquiries:
          inquiriesSnap?.docs.filter(
            (doc) => dashboardDate(String(doc.get("createdAt") ?? "")) === today
          ).length ?? 0,
        certificates: certificates.filter(
          (item) => dashboardDate(String(item.issuedAt ?? "")) === today
        ).length,
        exams: exams.filter((item) => completed(item) && item.examDate === today).length,
      },
      exams: {
        total: exams.length,
        completed: exams.filter(completed).length,
        scheduledToday: exams.filter(
          (item) => item.status === "scheduled" && item.examDate === today
        ).length,
        upcoming: exams.filter(
          (item) => item.status === "scheduled" && String(item.examDate ?? "") > today
        ).length,
      },
      certificates: certificates.filter((item) => item.status === "issued").length,
      marksheets:
        marksheetsSnap?.docs.filter((doc) => doc.get("revoked") !== true).length ?? 0,
    },
    metrics: {
      totalStudents: students.length,
      activeStudents: students.filter((s) => s.status === "active").length,
      newAdmissionsCount: newAdmissions.length,
      totalCourses: courses.length,
      activeBatches: batches.filter((b) => b.status === "active").length,
      totalStaff: staffSnap.size,
      todayAttendanceTotal: todayAttendance.length,
      todayAttendancePresent: presentToday,
      monthlyCollectionPaise,
      pendingFeesPaise,
    },
    attendanceSummary: {
      present: presentToday,
      absent: absentToday,
      leave: leaveToday,
    },
    recentAdmissions,
    recentFeeTransactions,
    pendingDuesList,
    upcomingExams,
    recentCertificates,
  };
}
