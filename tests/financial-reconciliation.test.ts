import { describe, expect, it } from "vitest";
import {
  isPostedFeePayment,
  reconcileFeePlansWithPayments,
} from "../src/lib/utils/fee-reconciliation";

describe("Financial Reconciliation & Payment Ledger Integrity", () => {
  it("excludes reversed, cancelled, failed, and pending payments from posted totals", () => {
    expect(isPostedFeePayment({ status: "posted" })).toBe(true);
    expect(isPostedFeePayment({})).toBe(true);
    expect(isPostedFeePayment({ status: "reversed" })).toBe(false);
    expect(isPostedFeePayment({ status: "cancelled" })).toBe(false);
    expect(isPostedFeePayment({ status: "failed" })).toBe(false);
    expect(isPostedFeePayment({ status: "pending" })).toBe(false);
  });

  it("reconciles ₹6,300 fee with ₹3,000 reversed UPI + ₹800 posted CASH to ₹800 paid & ₹5,500 pending", () => {
    const plans = [
      {
        id: "FPL_1",
        totalFeePaise: 630000,
        discountPaise: 0,
        // Stale values intentionally simulated:
        paidPaise: 380000,
        pendingPaise: 250000,
      },
    ];
    const payments = [
      {
        feePlanId: "FPL_1",
        amountPaise: 300000,
        status: "reversed" as const,
      },
      {
        feePlanId: "FPL_1",
        amountPaise: 80000,
        status: "posted" as const,
      },
    ];

    const res = reconcileFeePlansWithPayments(plans, payments);
    expect(res.discrepancyCount).toBe(1);
    expect(res.totalCollectedPaise).toBe(80000);
    expect(res.totalPendingPaise).toBe(550000);
    expect(res.reconciledPlans[0]?.paidPaise).toBe(80000);
    expect(res.reconciledPlans[0]?.pendingPaise).toBe(550000);
  });

  it("accounts for active refunds and ignores cancelled/failed refunds", () => {
    const plans = [
      {
        id: "FPL_2",
        totalFeePaise: 630000,
        discountPaise: 30000,
        paidPaise: 200000,
        pendingPaise: 400000,
      },
    ];
    const payments = [
      { feePlanId: "FPL_2", amountPaise: 200000, status: "posted" as const },
    ];
    const refunds = [
      { feePlanId: "FPL_2", amountPaise: 50000, status: "processed" },
      { feePlanId: "FPL_2", amountPaise: 20000, status: "cancelled" },
    ];

    const res = reconcileFeePlansWithPayments(plans, payments, refunds);
    expect(res.totalCollectedPaise).toBe(150000);
    expect(res.totalPendingPaise).toBe(450000);
  });
});
