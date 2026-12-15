import { requireSessionUser } from "@/lib/security/session";
import { listDefaultCourses } from "@/services/default-courses.service";
import { DefaultCoursesClient } from "@/features/super-admin/components/default-courses-client";

export const dynamic = "force-dynamic";

export default async function SuDefaultCoursesPage() {
  await requireSessionUser("super_admin");
  const courses = await listDefaultCourses();
  return <DefaultCoursesClient initialCourses={courses} />;
}
