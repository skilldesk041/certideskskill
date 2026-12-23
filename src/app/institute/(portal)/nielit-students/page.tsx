import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasStaffPermission } from "@/lib/security/permissions";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { nielitListQuerySchema } from "@/lib/validation/nielit";
import { listNielitStudents } from "@/services/nielit.service";
import { NielitStudentsClient } from "@/features/nielit/components/nielit-students-client";

export const metadata: Metadata = {
  title: "NIELIT Students",
  robots: { index: false, follow: false },
};

export default async function InstituteNielitStudentsPage() {
  const user = await getInstitutePortalSessionUser();
  if (!user) {
    redirect("/institute/login");
  }

  const initialQuery = nielitListQuerySchema.parse({ page: 1, pageSize: 25 });
  const initialData = await listNielitStudents(user, initialQuery);
  const canWrite = hasStaffPermission(user, "students:write");

  return <NielitStudentsClient initialData={initialData} canWrite={canWrite} />;
}
