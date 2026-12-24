import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { listInstituteStudentsPaginated } from "@/services/student.service";
import { computeMonthlyDueBreakdown } from "@/lib/finance/monthly-dues";
import { reconcileFeePlansWithPayments } from "@/lib/utils/fee-reconciliation";
import {
  StudentsDirectoryClient,
  type StudentFeeSummaryItem,
} from "@/features/students/components/students-directory-client";
import type { FeePaymentRecord, StudentFeePlanRecord } from "@/types/academic";

export const metadata: Metadata = {
  title: "Institute Students",
  robots: { index: false, follow: false },
};

export default async function InstituteStudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  const user = await getInstitutePortalSessionUser();
  if (!user) {
    redirect("/institute/login");
  }

  const institute = await resolveAuthorizedInstitute(user);
  const { search } = await searchParams;
  const db = getAdminFirestore();

  const [result, allStudentsSnap, feePlansSnap, feePaymentsSnap, feeRefundsSnap] =
    await Promise.all([
      listInstituteStudentsPaginated(user, {
        search,
        page: 1,
        pageSize: 15,
        excludeCompleted: true,
      }),
      studentsCollection().where("instituteId", "==", institute.id).get(),
      db.collection("student_fee_plans").where("instituteId", "==", institute.id).get(),
      db.collection("fee_payments").where("instituteId", "==", institute.id).get(),
      db.collection("fee_refunds").where("instituteId", "==", institute.id).get(),
    ]);

  let totalStudentsCount = 0;
  let activeStudentsCount = 0;
  let inactiveStudentsCount = 0;

  for (const doc of allStudentsSnap.docs) {
    const s = doc.data();
    if (s.deletedAt || s.status === "completed") continue;
    totalStudentsCount += 1;
    if (s.status === "active") activeStudentsCount += 1;
    else inactiveStudentsCount += 1;
  }

  const {
    reconciledPlans,
    totalCollectedPaise: totalRevenuePaise,
    totalPendingPaise,
  } = reconcileFeePlansWithPayments(
    feePlansSnap.docs.map((d) => d.data() as StudentFeePlanRecord),
    feePaymentsSnap.docs.map((d) => d.data() as FeePaymentRecord),
    feeRefundsSnap.docs.map(
      (d) => d.data() as { feePlanId?: string; amountPaise?: number; status?: string }
    )
  );

  const feeByStudentId: Record<string, StudentFeeSummaryItem> = {};

  for (const p of reconciledPlans) {
    const breakdown = computeMonthlyDueBreakdown(p);
    const prev = feeByStudentId[p.studentId] ?? {
      totalFeePaise: 0,
      paidPaise: 0,
      pendingPaise: 0,
      overduePaise: 0,
    };
    feeByStudentId[p.studentId] = {
      totalFeePaise: prev.totalFeePaise + Math.max(0, p.totalFeePaise - p.discountPaise),
      paidPaise: prev.paidPaise + p.paidPaise,
      pendingPaise: prev.pendingPaise + p.pendingPaise,
      overduePaise: (prev.overduePaise ?? 0) + breakdown.overduePaise,
    };
  }

  const pendingFeesStudentsCount = Object.values(feeByStudentId).filter(
    (f) => f.pendingPaise > 0
  ).length;

  return (
    <StudentsDirectoryClient
      initialItems={result.items}
      initialTotal={result.total}
      initialTotalPages={result.totalPages}
      initialSearch={search ?? ""}
      kpis={{
        totalStudentsCount,
        activeStudentsCount,
        inactiveStudentsCount,
        pendingFeesStudentsCount,
        totalPendingPaise,
        totalRevenuePaise,
      }}
      feeByStudentId={feeByStudentId}
    />
  );
}
