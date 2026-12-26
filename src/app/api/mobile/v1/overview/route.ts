import { requireSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { getInstituteDashboardData } from "@/services/institute-dashboard.service";
import { getStudentDashboardData } from "@/services/student-portal.service";
import { getSuperAdminDashboardData } from "@/services/su-dashboard.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const amount = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    paise / 100
  );
const metric = (label: string, value: string | number) => ({
  label,
  value: String(value),
});
const reply = (title: string, subtitle: string, metrics: ReturnType<typeof metric>[]) => {
  const response = jsonOk({ title, subtitle, metrics });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
};

export async function GET() {
  try {
    const actor = await requireSessionUser();
    if (actor.mustChangePassword)
      return jsonError(
        403,
        "PASSWORD_CHANGE_REQUIRED",
        "Change your password before continuing."
      );
    if (actor.role === "student") {
      const data = await getStudentDashboardData(actor);
      return reply(data.student.fullName, data.institute.name, [
        metric("Course", data.student.courseName),
        metric(
          "Attendance",
          data.attendanceTotalDays ? data.attendancePct + "%" : "No attendance recorded"
        ),
        metric("Upcoming exams", data.upcomingExams.length),
        metric("Certificates issued", data.certificateCount),
        metric("Pending fees", amount(data.feeSummary.pendingFeePaise)),
      ]);
    }
    if (actor.role === "super_admin") {
      const { metrics } = await getSuperAdminDashboardData();
      return reply("Platform overview", "Super Admin", [
        metric("Institutes", metrics.totalInstitutes),
        metric("Active institutes", metrics.activeInstitutes),
        metric("Students", metrics.totalStudents),
        metric("Pending payments", metrics.pendingPaymentsCount),
      ]);
    }
    const institute = await resolveAuthorizedInstitute(actor);
    const students = hasStaffPermission(actor, "students:read");
    const fees = hasStaffPermission(actor, "fees:read");
    const attendance = hasStaffPermission(actor, "attendance:read");
    if (!students && !fees && !attendance)
      return reply(institute.name, institute.code, []);
    const { metrics } = await getInstituteDashboardData(institute.id, "month");
    return reply(institute.name, institute.code, [
      ...(students
        ? [
            metric("Students", metrics.totalStudents),
            metric("Active students", metrics.activeStudents),
          ]
        : []),
      ...(fees
        ? [
            metric("Fees collected this month", amount(metrics.monthlyCollectionPaise)),
            metric("Pending fees", amount(metrics.pendingFeesPaise)),
          ]
        : []),
      ...(attendance ? [metric("Present today", metrics.todayAttendancePresent)] : []),
    ]);
  } catch (error) {
    return handleApiError(error);
  }
}
