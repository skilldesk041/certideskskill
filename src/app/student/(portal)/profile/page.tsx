import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { getStudentCourseAndBatch } from "@/services/student-portal.service";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "My Profile",
  robots: { index: false, follow: false },
};

export default async function StudentProfilePage() {
  const user = await getSessionUser();
  if (!user || user.role !== "student") redirect("/student/login");

  const { student, institute, course, batch } = await getStudentCourseAndBatch(user);
  const photo = student.photoDataUrl || student.photoUrl || null;
  const initials = student.fullName
    .split(" ")
    .map((p) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const admissionDate = student.admissionDate ?? student.createdAt.slice(0, 10);
  const startDate = student.sessionFromDate ?? admissionDate;
  const endDate = student.sessionToDate ?? "Not Configured";

  return (
    <div className="space-y-6">
      {/* Profile Header */}
      <Card>
        <CardContent className="flex flex-col items-start gap-4 pt-5 sm:flex-row sm:items-center">
          {photo ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={photo}
              alt={student.fullName}
              className="h-20 w-20 shrink-0 rounded-2xl border border-slate-200 object-cover shadow-xs"
            />
          ) : (
            <div className="bg-primary/10 text-primary flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl text-2xl font-bold">
              {initials || "ST"}
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary">{student.studentCode}</Badge>
              <Badge variant={student.status === "active" ? "success" : "danger"}>
                {student.status}
              </Badge>
            </div>
            <h2 className="text-foreground text-xl font-bold sm:text-2xl">
              {student.fullName}
            </h2>
            <p className="text-muted text-sm">
              {student.courseName} &bull; {institute.name} ({institute.code})
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Personal Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Full Name</span>
              <span className="font-medium">{student.fullName}</span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Student ID</span>
              <span className="font-mono font-semibold">{student.studentCode}</span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Date of Birth</span>
              <span className="font-mono text-xs">{student.dob || "—"}</span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Gender</span>
              <span className="capitalize">{student.gender || "—"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Qualification</span>
              <span className="font-medium">{student.qualification || "—"}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Contact Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="border-border flex justify-between gap-4 border-b pb-2">
              <span className="text-muted shrink-0">Email</span>
              <span className="truncate font-medium">{student.email}</span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Phone Number</span>
              <span className="font-mono font-medium">{student.phone}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted shrink-0">Address</span>
              <span className="text-right font-medium">{student.address || "—"}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Guardian Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Father / Guardian Name</span>
              <span className="font-medium">{student.guardianName || "—"}</span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Mother Name</span>
              <span className="font-medium">{student.motherName || "—"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Guardian Phone</span>
              <span className="font-mono font-medium">
                {student.guardianPhone || "—"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Academic, Course &amp; Admission Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Institute</span>
              <span className="font-medium">
                {institute.name} ({institute.code})
              </span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Enrolled Course</span>
              <span className="font-medium">
                {course?.name ?? student.courseName}
                {course?.duration ? ` (${course.duration})` : ""}
              </span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Batch &amp; Timing</span>
              <span className="font-medium">
                {batch?.name ?? student.batchName}
                {batch?.timing ? ` (${batch.timing})` : ""}
              </span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Admission Date</span>
              <span className="font-mono text-xs">{admissionDate}</span>
            </div>
            <div className="border-border flex justify-between border-b pb-2">
              <span className="text-muted">Course Start / End</span>
              <span className="font-mono text-xs">
                {startDate} → {endDate}
              </span>
            </div>
            <p className="text-muted pt-1 text-xs">
              Academic and admission records are managed by your institute administrator.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
