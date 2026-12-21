import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AuthError, getInstitutePortalSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { getCourseById } from "@/services/academic.service";
import { Badge } from "@/components/ui/badge";
import { ManageCourseSubjectsClient } from "@/features/institutes/components/manage-course-subjects-client";

export const metadata: Metadata = {
  title: "Course Details",
  robots: { index: false, follow: false },
};

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const user = await getInstitutePortalSessionUser();
  if (!user) {
    redirect("/login/institute");
  }
  const { courseId } = await params;

  let course;
  try {
    course = await getCourseById(user, courseId);
  } catch (error) {
    if (error instanceof AuthError && error.status === 404) notFound();
    throw error;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          prefetch={false}
          href="/institute/courses"
          className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Courses
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h2 className="text-foreground text-2xl font-bold tracking-tight">
            {course.name}
          </h2>
          <Badge variant={course.status === "active" ? "success" : "outline"}>
            {course.status}
          </Badge>
        </div>
        <p className="text-muted text-xs">
          Code: {course.code} · Duration: {course.duration} · Fee: ₹
          {(course.feePaise / 100).toFixed(2)}
        </p>
      </div>

      <ManageCourseSubjectsClient
        course={course}
        canWrite={hasStaffPermission(user, "courses:write")}
      />
    </div>
  );
}
