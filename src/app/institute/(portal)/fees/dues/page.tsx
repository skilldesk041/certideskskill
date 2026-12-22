import { redirect } from "next/navigation";
import { requireSessionUser } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { studentsCollection } from "@/lib/firebase/firestore";
import { getInstituteFinanceOverview } from "@/services/institute-finance.service";
import { computeMonthlyDueBreakdown } from "@/lib/finance/monthly-dues";
import {
  FeeDuesClient,
  type FeeDueRowItem,
} from "@/features/finance/components/fee-dues-client";
import type { StudentRecord } from "@/types/domain";

export default async function InstituteFeeDuesPage() {
  const user = await requireSessionUser().catch(() => null);
  if (!user) redirect("/login/institute");

  const [data, institute] = await Promise.all([
    getInstituteFinanceOverview(user),
    resolveAuthorizedInstitute(user),
  ]);
  const duePlans = data.plans.filter((p) => p.pendingPaise > 0);

  const studentSnap = await studentsCollection()
    .where("instituteId", "==", institute.id)
    .get();
  const studentById = new Map<string, StudentRecord>();
  for (const doc of studentSnap.docs) {
    const stu = doc.data();
    studentById.set(stu.id, stu);
  }

  const rows: FeeDueRowItem[] = duePlans.map((p) => {
    const breakdown = computeMonthlyDueBreakdown(p);
    const stu = studentById.get(p.studentId);
    return {
      id: p.id,
      studentId: p.studentId,
      studentCode: p.studentCode || stu?.studentCode || "",
      studentName: p.studentName || stu?.fullName || "",
      courseName: p.courseName || stu?.courseName || "",
      batchName: stu?.batchName ?? "",
      phone: stu?.phone ?? "",
      email: stu?.email ?? "",
      guardianName: stu?.guardianName ?? "",
      guardianPhone: stu?.guardianPhone ?? "",
      address: stu?.address ?? "",
      admissionDate: stu?.admissionDate ?? stu?.createdAt?.slice(0, 10) ?? "",
      studentStatus: stu?.status ?? "active",
      totalFeePaise: p.totalFeePaise,
      paidPaise: p.paidPaise,
      discountPaise: p.discountPaise,
      pendingPaise: p.pendingPaise,
      overduePaise: breakdown.overduePaise,
      dueThisMonthPaise: breakdown.dueThisMonthPaise,
      upcomingPaise: breakdown.upcomingPaise,
      overallStatus: breakdown.overallStatus,
    };
  });

  return <FeeDuesClient rows={rows} />;
}
