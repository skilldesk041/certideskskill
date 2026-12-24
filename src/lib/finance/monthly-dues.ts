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

export function resolveFeeStartMonth(...dates: Array<string | null | undefined>): string {
  for (const date of dates) {
    const month = date?.trim().slice(0, 7);
    if (month && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return month;
  }
  return "";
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
  const protectedMonths = new Map(
    plan.protectedInstallments?.map(({ label, monthKey }) => [label, monthKey])
  );

  const rawItems: Array<{ label: string; monthKey: string; amountPaise: number }> = [];

  if (plan.certificateFeePaise !== undefined) {
    rawItems.push(...(plan.retainedInstallments ?? []).map((item) => ({ ...item })));
    if (plan.certificateFeePaise > 0) {
      rawItems.push({
        label: "Certificate Fee",
        monthKey: toMonthKey(validStart),
        amountPaise: plan.certificateFeePaise,
      });
    }
  } else if (months > 0 && monthly > 0) {
    if (admission > 0) {
      rawItems.push({
        label: "Admission Fee",
        monthKey: toMonthKey(validStart),
        amountPaise: admission,
      });
    }
    const monthlyItems = [...protectedMonths]
      .filter(
        ([label]) => !["Admission Fee", "Additional Fee", "Course Fee"].includes(label)
      )
      .map(([label, monthKey]) => ({ label, monthKey, amountPaise: monthly }));
    const occupiedMonths = new Set(monthlyItems.map(({ monthKey }) => monthKey));
    for (let offset = 0; monthlyItems.length < months; offset++) {
      const d = addMonths(validStart, offset);
      const monthKey = toMonthKey(d);
      if (occupiedMonths.has(monthKey)) continue;
      monthlyItems.push({
        label: d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
        monthKey,
        amountPaise: monthly,
      });
    }
    rawItems.push(...monthlyItems.sort((a, b) => a.monthKey.localeCompare(b.monthKey)));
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

  for (const item of rawItems) {
    item.monthKey = protectedMonths.get(item.label) ?? item.monthKey;
  }

  const totalCredit = Math.max(0, plan.paidPaise + plan.discountPaise);
  const paidByLabel = plan.paidByLabel ?? {};
  const directAppliedByIdx = rawItems.map((item) => {
    const direct = Math.max(0, paidByLabel[item.label] ?? 0);
    return Math.min(item.amountPaise, direct);
  });
  const totalDirectApplied = directAppliedByIdx.reduce((a, b) => a + b, 0);
  let remainingCredit = Math.max(0, totalCredit - totalDirectApplied);
  const installmentIndexes = new Map(rawItems.map(({ label }, index) => [label, index]));
  const creditOrder = new Set([
    ...[...protectedMonths.keys()].map((label) => installmentIndexes.get(label)),
    ...rawItems.map((_, index) => index),
  ]);
  for (const index of creditOrder) {
    if (index === undefined || remainingCredit <= 0) continue;
    const applied = directAppliedByIdx[index] ?? 0;
    const fifoExtra = Math.min(
      Math.max(0, rawItems[index]!.amountPaise - applied),
      remainingCredit
    );
    directAppliedByIdx[index] = applied + fifoExtra;
    remainingCredit -= fifoExtra;
  }
  let overduePaise = 0;
  let dueThisMonthPaise = 0;
  let upcomingPaise = 0;

  const installments: MonthlyInstallmentItem[] = rawItems.map((item, idx) => {
    const applied = directAppliedByIdx[idx] ?? 0;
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

export function rescheduleFeePlan(plan: StudentFeePlanRecord, feeStartMonth: string) {
  const dates = { feeStartMonth, startDate: `${feeStartMonth}-01` };
  const settled = computeMonthlyDueBreakdown(plan).installments.filter(
    ({ paidPaise }) => paidPaise > 0
  );
  const proposed = computeMonthlyDueBreakdown({
    ...plan,
    ...dates,
    protectedInstallments: [],
  });
  const conflicts = settled.some(
    (item) =>
      !proposed.installments.some(
        ({ label, monthKey, paidPaise }) =>
          label === item.label &&
          monthKey === item.monthKey &&
          paidPaise === item.paidPaise
      )
  );
  // Keep existing FIFO allocations ahead of unpaid months when the new start moves earlier.
  const settledByLabel = new Map(settled.map((item) => [item.label, item]));
  const protectedLabels = new Set([
    ...(plan.protectedInstallments ?? []).map(({ label }) => label),
    ...settledByLabel.keys(),
  ]);
  const protectedInstallments = [...protectedLabels].flatMap((label) => {
    const item = settledByLabel.get(label);
    return item ? [{ label, monthKey: item.monthKey }] : [];
  });
  return { conflicts, changes: { ...dates, protectedInstallments } };
}
