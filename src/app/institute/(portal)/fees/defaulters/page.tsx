import { redirect } from "next/navigation";
import { requireSessionUser } from "@/lib/security/session";
import { getInstituteFinanceOverview } from "@/services/institute-finance.service";
import { listInstituteStudentsPaginated } from "@/services/student.service";
import { getFeeFollowUpsOverview } from "@/services/fee-followup.service";
import { FeeDefaultersClient } from "@/features/finance/components/fee-defaulters-client";

export const dynamic = "force-dynamic";

export default async function InstituteFeeDefaultersPage() {
  const user = await requireSessionUser("institute").catch(() => null);
  if (!user) redirect("/login/institute");

  const [finance, studentsPage, followUps] = await Promise.all([
    getInstituteFinanceOverview(user, { range: "all" }),
    listInstituteStudentsPaginated(user, { status: "all", page: 1, pageSize: 500 }),
    getFeeFollowUpsOverview(user, { page: 1, pageSize: 100 }).catch(() => null),
  ]);

  return (
    <FeeDefaultersClient
      plans={finance.plans}
      refunds={finance.refunds}
      students={studentsPage.items}
      followUpRows={followUps?.rows ?? []}
      todayIso={followUps?.todayIso ?? new Date().toISOString().slice(0, 10)}
      staffOptions={followUps?.filters.staff ?? []}
    />
  );
}
