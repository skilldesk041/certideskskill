import { redirect } from "next/navigation";
import { requireSessionUser } from "@/lib/security/session";
import { studentsCollection } from "@/lib/firebase/firestore";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { getInstituteFinanceOverview } from "@/services/institute-finance.service";
import { FeeTransactionsClient } from "@/features/finance/components/fee-transactions-client";

export default async function InstituteFeeTransactionsPage() {
  const user = await requireSessionUser().catch(() => null);
  if (!user) redirect("/login/institute");

  const [data, institute] = await Promise.all([
    getInstituteFinanceOverview(user, { range: "all" }),
    resolveAuthorizedInstitute(user),
  ]);

  const studentsSnap = await studentsCollection()
    .where("instituteId", "==", institute.id)
    .get();
  const studentPhones: Record<string, string> = {};
  for (const doc of studentsSnap.docs) {
    const s = doc.data();
    if (s.phone) {
      studentPhones[doc.id] = s.phone;
    }
  }

  return (
    <FeeTransactionsClient
      initialPayments={data.payments}
      plans={data.plans}
      studentPhones={studentPhones}
      instituteName={data.instituteName || institute.name}
    />
  );
}
