import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import {
  listCompletedStudents,
  type CompletedStudentsTab,
} from "@/services/completed-students.service";
import { CompletedStudentsClient } from "@/features/students/components/completed-students-client";

export const metadata: Metadata = {
  title: "Completed Students",
  robots: { index: false, follow: false },
};

const tabs = [
  { id: "completed", label: "Completed" },
  { id: "duration-ended", label: "Duration Ended" },
  { id: "certificate-only", label: "Certificate Only" },
] as const;

export default async function CompletedStudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await getInstitutePortalSessionUser();
  if (!user) redirect("/institute/login");
  if (!hasStaffPermission(user, "students:read")) notFound();
  const { tab: selected } = await searchParams;
  const tab: CompletedStudentsTab =
    tabs.find(({ id }) => id === selected)?.id ?? "completed";
  const students = await listCompletedStudents(user, tab);

  return (
    <div className="space-y-5">
      <h1 className="text-foreground text-2xl font-bold">Completed Students</h1>
      <nav className="flex flex-wrap gap-2" aria-label="Student completion views">
        {tabs.map(({ id, label }) => (
          <Link
            key={id}
            prefetch={false}
            aria-current={tab === id ? "page" : undefined}
            className={`rounded-lg border px-3 py-2 text-sm ${tab === id ? "border-primary text-primary font-semibold" : "border-border text-muted"}`}
            href={`/institute/completed-students?tab=${id}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <CompletedStudentsClient
        key={tab}
        students={students}
        canWrite={hasStaffPermission(user, "students:write")}
      />
    </div>
  );
}
