import type { StudentFeePlanRecord } from "@/types/academic";

export type InstallmentStatus = "PAID" | "PARTIAL" | "OVERDUE" | "DUE" | "UPCOMING";

export interface MonthlyInstallmentItem {
  index: number;
  label: string;
  monthKey: string;
  dueDate: string;
  amountPaise: number;
  paidPaise: number;
  pendingPaise: number;
  status: InstallmentStatus;
}

export interface MonthlyDueBreakdown {
  courseFeePaise: number;
  admissionFeePaise: number;
  overduePaise: number;
  dueThisMonthPaise: number;
  upcomingPaise: number;
  overallStatus: InstallmentStatus;
  installments: MonthlyInstallmentItem[];
}

function toMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function addMonths(base: Date, offset: number): Date {
  return new Date(base.getFullYear(), base.getMonth() + offset, 1);
}

function parseStartMonthDate(raw: string | undefined, fallback: Date): Date {
  if (raw) {
    const match = /^(\d{4})-(\d{2})/.exec(raw.trim());
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      if (
        Number.isInteger(year) &&
        Number.isInteger(month) &&
        month >= 1 &&
        month <= 12
      ) {
        return new Date(year, month - 1, 1);
      }
    }
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
    }
  }
  return new Date(fallback.getFullYear(), fallback.getMonth(), 1);
}

export function computeMonthlyDueBreakdown(
  plan: StudentFeePlanRecord,
  nowDate = new Date()
): MonthlyDueBreakdown {
  const currentMonthKey = toMonthKey(nowDate);
  const validStart = parseStartMonthDate(
    plan.feeStartMonth || plan.startDate || plan.createdAt,
    nowDate
  );

  const months = plan.durationMonths && plan.durationMonths > 0 ? plan.durationMonths : 0;
  const monthly = plan.monthlyFeePaise ?? 0;
  const admission = plan.admissionFeePaise ?? 0;

  const rawItems: Array<{ label: string; monthKey: string; amountPaise: number }> = [];

  if (months > 0 && monthly > 0) {
    if (admission > 0) {
      rawItems.push({
        label: "Admission Fee",
        monthKey: toMonthKey(validStart),
        amountPaise: admission,
      });
    }
    for (let i = 0; i < months; i++) {
      const d = addMonths(validStart, i);
      rawItems.push({
        label: d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
        monthKey: toMonthKey(d),
        amountPaise: monthly,
      });
    }
    const scheduledSum = rawItems.reduce((acc, it) => acc + it.amountPaise, 0);
    if (plan.totalFeePaise > scheduledSum) {
      rawItems.push({
        label: "Additional Fee",
        monthKey: toMonthKey(validStart),
        amountPaise: plan.totalFeePaise - scheduledSum,
      });
    }
  } else {
    rawItems.push({
      label: "Course Fee",
      monthKey: toMonthKey(validStart),
      amountPaise: plan.totalFeePaise,
    });
  }

  const totalCredit = Math.max(0, plan.paidPaise + plan.discountPaise);
  const paidByLabel =
    (plan as { paidByLabel?: Record<string, number> }).paidByLabel ?? {};
  const directAppliedByIdx = rawItems.map((item) => {
    const direct = Math.max(0, paidByLabel[item.label] ?? 0);
    return Math.min(item.amountPaise, direct);
  });
  const totalDirectApplied = directAppliedByIdx.reduce((a, b) => a + b, 0);
  let remainingCredit = Math.max(0, totalCredit - totalDirectApplied);
  let overduePaise = 0;
  let dueThisMonthPaise = 0;
  let upcomingPaise = 0;

  const installments: MonthlyInstallmentItem[] = rawItems.map((item, idx) => {
    const directApplied = directAppliedByIdx[idx] ?? 0;
    const fifoExtra = Math.min(
      Math.max(0, item.amountPaise - directApplied),
      remainingCredit
    );
    remainingCredit -= fifoExtra;
    const applied = directApplied + fifoExtra;
    const pending = Math.max(0, item.amountPaise - applied);

    let status: InstallmentStatus = "PAID";
    if (pending > 0) {
      if (item.monthKey < currentMonthKey) {
        status = applied > 0 ? "PARTIAL" : "OVERDUE";
        overduePaise += pending;
      } else if (item.monthKey === currentMonthKey) {
        status = applied > 0 ? "PARTIAL" : "DUE";
        dueThisMonthPaise += pending;
      } else {
        status = applied > 0 ? "PARTIAL" : "UPCOMING";
        upcomingPaise += pending;
      }
    }

    return {
      index: idx,
      label: item.label,
      monthKey: item.monthKey,
      dueDate: `${item.monthKey}-10`,
      amountPaise: item.amountPaise,
      paidPaise: applied,
      pendingPaise: pending,
      status,
    };
  });

  let overallStatus: InstallmentStatus = "PAID";
  if (overduePaise > 0) overallStatus = "OVERDUE";
  else if (dueThisMonthPaise > 0) overallStatus = "DUE";
  else if (upcomingPaise > 0) overallStatus = "UPCOMING";

  return {
    courseFeePaise: Math.max(0, plan.totalFeePaise - admission),
    admissionFeePaise: admission,
    overduePaise,
    dueThisMonthPaise,
    upcomingPaise,
    overallStatus,
    installments,
  };
}
