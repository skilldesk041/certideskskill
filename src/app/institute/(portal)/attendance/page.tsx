import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { listBatches, listCourses } from "@/services/academic.service";
import { listInstituteStudents } from "@/services/student.service";
import {
  getAttendanceSettings,
  getDailyAttendanceOverview,
} from "@/services/attendance.service";
import { getTodayIst } from "@/lib/attendance/helpers";
import { AttendanceWorkspace } from "@/features/attendance/components/attendance-workspace";

export const metadata: Metadata = {
  title: "Attendance Management",
  robots: { index: false, follow: false },
};

export default async function InstituteAttendancePage() {
  const user = await getInstitutePortalSessionUser();
  if (!user) {
    redirect("/institute/login");
  }
  if (!hasStaffPermission(user, "attendance:read")) {
    redirect("/institute/dashboard");
  }

  const today = getTodayIst();
  const [courses, batches, students, settings, overview] = await Promise.all([
    hasStaffPermission(user, "courses:read") ? listCourses(user) : Promise.resolve([]),
    hasStaffPermission(user, "batches:read") ? listBatches(user) : Promise.resolve([]),
    hasStaffPermission(user, "students:read")
      ? listInstituteStudents(user)
      : Promise.resolve([]),
    getAttendanceSettings(user),
    getDailyAttendanceOverview(user, { date: today }),
  ]);

  const canWrite = hasStaffPermission(user, "attendance:write");
  const canEditSettings =
    user.role === "institute_admin" ||
    user.role === "super_admin" ||
    hasStaffPermission(user, "settings:write");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
          Attendance Management
        </h1>
        <p className="text-muted text-sm">
          Mark daily attendance, track monthly registers, monitor batch completion, and
          manage attendance follow-ups.
        </p>
      </div>
      <AttendanceWorkspace
        courses={courses}
        batches={batches}
        students={students}
        initialSettings={settings}
        initialOverview={overview}
        canWrite={canWrite}
        canEditSettings={canEditSettings}
      />
    </div>
  );
}
