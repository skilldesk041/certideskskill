import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { listCourses } from "@/services/academic.service";
import { listExaminations } from "@/services/exam.service";
import { listInstituteStudents } from "@/services/student.service";
import { listInstituteCertificates } from "@/services/certificate.service";
import { DirectMarksheetEntry } from "@/features/exams/components/direct-marksheet-entry";
import { MarksheetsListClient } from "@/features/exams/components/marksheets-list-client";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Marksheets",
  robots: { index: false, follow: false },
};

export default async function InstituteMarksheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ studentId?: string }>;
}) {
  const user = await getInstitutePortalSessionUser();
  if (!user) {
    redirect("/institute/login");
  }
  if (!hasStaffPermission(user, "exams:read")) {
    redirect("/institute/dashboard");
  }

  const { studentId } = await searchParams;

  const [institute, examData, students, courses, certificates] = await Promise.all([
    resolveAuthorizedInstitute(user),
    listExaminations(user),
    listInstituteStudents(user),
    listCourses(user),
    listInstituteCertificates(user).catch(() => []),
  ]);
  const issuedCertStudentIds = new Set(
    certificates.filter((c) => c.status === "issued").map((c) => c.studentId)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-foreground text-xl font-bold tracking-tight">
            Print-Ready Marksheets
          </h2>
          <p className="text-muted text-sm">
            Structured subject-wise academic transcripts for {institute.name}.
          </p>
        </div>
        <Link
          prefetch={false}
          href="/institute/examinations"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Manage Exams &amp; Marks
        </Link>
      </div>

      <DirectMarksheetEntry
        students={students.map((s) => ({
          id: s.id,
          fullName: s.fullName,
          studentCode: s.studentCode,
          courseId: s.courseId ?? null,
          courseName: s.courseName,
          certificateIssued: issuedCertStudentIds.has(s.id),
        }))}
        courses={courses}
        defaultStudentId={studentId}
      />

      {examData.marksheets.length === 0 ? (
        <Card>
          <CardContent className="text-muted py-10 text-center text-sm">
            No marksheets generated yet. Enter marks in Examinations first.
          </CardContent>
        </Card>
      ) : (
        <MarksheetsListClient
          marksheets={examData.marksheets}
          canPrintExport={user.role === "institute_admin"}
        />
      )}
    </div>
  );
}
