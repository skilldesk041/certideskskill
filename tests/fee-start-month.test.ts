import { describe, expect, it } from "vitest";
import {
  computeMonthlyDueBreakdown,
  rescheduleFeePlan,
} from "@/lib/finance/monthly-dues";
import type { StudentFeePlanRecord } from "@/types/academic";

const plan: StudentFeePlanRecord = {
  id: "plan",
  instituteId: "institute",
  studentId: "student",
  studentCode: "STUDENT",
  studentName: "Test Student",
  courseName: "Test Course",
  startDate: "2026-01-01",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  durationMonths: 3,
  monthlyFeePaise: 10_000,
  totalFeePaise: 30_000,
  discountPaise: 0,
  paidPaise: 0,
  pendingPaise: 30_000,
};

describe("fee start month", () => {
  const now = new Date(2026, 2, 15);

  it("regenerates unpaid installments and recalculates due buckets", () => {
    const { changes, conflicts } = rescheduleFeePlan(plan, "2026-02");
    const breakdown = computeMonthlyDueBreakdown({ ...plan, ...changes }, now);
    expect(conflicts).toBe(false);
    expect(breakdown.installments.map(({ monthKey }) => monthKey)).toEqual([
      "2026-02",
      "2026-03",
      "2026-04",
    ]);
    expect(breakdown).toMatchObject({
      overduePaise: 10_000,
      dueThisMonthPaise: 10_000,
      upcomingPaise: 10_000,
    });
  });

  it("keeps FIFO and labeled settlements on their original months across repeated edits", () => {
    const paid = {
      ...plan,
      paidPaise: 13_000,
      pendingPaise: 17_000,
      paidByLabel: { "March 2026": 3_000 },
    };
    const first = rescheduleFeePlan(paid, "2026-03");
    expect(first.conflicts).toBe(true);
    const firstPlan = { ...paid, ...first.changes };
    const before = computeMonthlyDueBreakdown(paid, now);
    const after = computeMonthlyDueBreakdown(firstPlan, now);
    expect(after.installments.map(({ monthKey }) => monthKey)).toEqual([
      "2026-01",
      "2026-03",
      "2026-04",
    ]);
    const paidRows = (breakdown: typeof before) =>
      breakdown.installments
        .filter(({ paidPaise }) => paidPaise > 0)
        .map(({ index: _index, ...item }) => item);
    expect(paidRows(after)).toEqual(paidRows(before));
    expect(after).toMatchObject({
      overduePaise: 0,
      dueThisMonthPaise: 7_000,
      upcomingPaise: 10_000,
    });
    const second = rescheduleFeePlan(firstPlan, "2025-12");
    const repeated = computeMonthlyDueBreakdown({ ...firstPlan, ...second.changes }, now);
    expect(paidRows(repeated)).toEqual(paidRows(before));
    expect(repeated.installments.reduce((sum, item) => sum + item.pendingPaise, 0)).toBe(
      17_000
    );
  });

  it("preserves a partially paid single fee and its original due date", () => {
    const single = { ...plan, durationMonths: 0, paidPaise: 5_000, pendingPaise: 25_000 };
    const { changes, conflicts } = rescheduleFeePlan(single, "2026-06");
    expect(conflicts).toBe(true);
    expect(
      computeMonthlyDueBreakdown({ ...single, ...changes }, now).installments
    ).toEqual(computeMonthlyDueBreakdown(single, now).installments);
  });
});
