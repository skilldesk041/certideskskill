import { requireSessionUser } from "@/lib/security/session";
import { listCourses } from "@/services/academic.service";
import { listInquiries } from "@/services/inquiry.service";
import { InquiriesClient } from "@/features/students/components/inquiries-client";

export const dynamic = "force-dynamic";

export default async function InstituteInquiriesPage() {
  const actor = await requireSessionUser("institute");
  const [inquiries, courses] = await Promise.all([
    listInquiries(actor),
    listCourses(actor),
  ]);
  return <InquiriesClient initialInquiries={inquiries} courses={courses} />;
}
