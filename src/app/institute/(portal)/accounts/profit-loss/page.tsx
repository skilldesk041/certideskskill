import { redirect } from "next/navigation";
import { requireSessionUser } from "@/lib/security/session";
import { getInstituteProfitLossReport } from "@/services/institute-finance.service";
import { ProfitLossClient } from "@/features/institutes/components/profit-loss-client";

export default async function InstituteAccountsProfitLossPage() {
  const user = await requireSessionUser().catch(() => null);
  if (!user) redirect("/login/institute");

  const initialReport = await getInstituteProfitLossReport(user);

  return <ProfitLossClient initialReport={initialReport} />;
}
