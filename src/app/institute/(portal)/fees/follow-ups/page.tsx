import { redirect } from "next/navigation";
import { requireSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { FeeFollowUpsClient } from "@/features/finance/components/fee-follow-ups-client";

export const dynamic = "force-dynamic";

export default async function InstituteFeeFollowUpsPage({
  searchParams,
}: {
  searchParams: Promise<{ studentId?: string }>;
}) {
  const user = await requireSessionUser("institute").catch(() => null);
  if (!user) redirect("/login/institute");
  if (
    !hasStaffPermission(user, "fee_followups:view") &&
    !hasStaffPermission(user, "fees:read")
  ) {
    redirect("/institute/dashboard");
  }
  const { studentId } = await searchParams;
  return <FeeFollowUpsClient initialStudentId={studentId} />;
}
