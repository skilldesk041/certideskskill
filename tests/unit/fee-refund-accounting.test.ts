import { describe, expect, it } from "vitest";

interface MockPayment {
  id: string;
  amountPaise: number;
  status?: "posted" | "reversed";
}

interface MockRefund {
  id: string;
  originalPaymentId: string;
  amountPaise: number;
  paymentMethod: "cash" | "upi" | "bank_transfer";
  status: "processed" | "cancelled" | "failed";
  createdAt: string;
}

interface MockLedgerEntry {
  id: string;
  entryType: "income" | "expense";
  categoryId: string;
  amountPaise: number;
  status: "posted" | "reversed";
  date: string;
}

function computeRefundablePaise(
  payment: MockPayment,
  existingRefunds: MockRefund[]
): number {
  if (payment.status === "reversed") return 0;
  const alreadyRefunded = existingRefunds
    .filter(
      (r) =>
        r.originalPaymentId === payment.id &&
        r.status !== "cancelled" &&
        r.status !== "failed"
    )
    .reduce((sum, r) => sum + r.amountPaise, 0);
  return Math.max(0, payment.amountPaise - alreadyRefunded);
}

function computeProfitLossSummary(params: {
  payments: MockPayment[];
  refunds: MockRefund[];
  ledgerEntries: MockLedgerEntry[];
  startDate?: string;
  endDate?: string;
}) {
  const inRange = (d: string) => {
    if (params.startDate && d < params.startDate) return false;
    if (params.endDate && d > params.endDate) return false;
    return true;
  };

  const grossFeePaise = params.payments
    .filter((p) => p.status !== "reversed")
    .reduce((sum, p) => sum + p.amountPaise, 0);

  const postedRefundsPaise = params.refunds
    .filter((r) => {
      const st = r.status.toLowerCase();
      return (
        (st === "processed" || st === "completed" || st === "posted") &&
        inRange(r.createdAt.slice(0, 10))
      );
    })
    .reduce((sum, r) => sum + r.amountPaise, 0);

  const otherIncomePaise = params.ledgerEntries
    .filter((e) => e.entryType === "income" && e.status === "posted" && inRange(e.date))
    .reduce((sum, e) => sum + e.amountPaise, 0);

  const operatingExpensesPaise = params.ledgerEntries
    .filter(
      (e) =>
        e.entryType === "expense" &&
        e.status === "posted" &&
        e.categoryId !== "fee_refund" &&
        inRange(e.date)
    )
    .reduce((sum, e) => sum + e.amountPaise, 0);

  const netFeeCollectionsPaise = grossFeePaise - postedRefundsPaise;
  const operationalSurplusPaise =
    netFeeCollectionsPaise + otherIncomePaise - operatingExpensesPaise;

  return {
    grossFeePaise,
    postedRefundsPaise,
    netFeeCollectionsPaise,
    otherIncomePaise,
    operatingExpensesPaise,
    operationalSurplusPaise,
  };
}

describe("Fee Refund Accounting & P&L Reconciliation", () => {
  it("reduces net fee collection and operational surplus on full and partial refunds", () => {
    const payments: MockPayment[] = [
      { id: "FPY_1", amountPaise: 5000000, status: "posted" },
    ]; // ₹50,000
    const refunds: MockRefund[] = [
      {
        id: "FRF_1",
        originalPaymentId: "FPY_1",
        amountPaise: 500000, // ₹5,000
        paymentMethod: "cash",
        status: "processed",
        createdAt: "2026-12-13T10:00:00.000Z",
      },
    ];
    const ledgerEntries: MockLedgerEntry[] = [
      {
        id: "LED_1",
        entryType: "expense",
        categoryId: "fee_refund",
        amountPaise: 500000,
        status: "posted",
        date: "2026-12-13",
      },
      {
        id: "LED_2",
        entryType: "expense",
        categoryId: "rent",
        amountPaise: 1000000, // ₹10,000
        status: "posted",
        date: "2026-12-13",
      },
    ];

    const pl = computeProfitLossSummary({ payments, refunds, ledgerEntries });
    expect(pl.grossFeePaise).toBe(5000000);
    expect(pl.postedRefundsPaise).toBe(500000);
    expect(pl.netFeeCollectionsPaise).toBe(4500000); // ₹45,000
    expect(pl.operatingExpensesPaise).toBe(1000000); // ₹10,000 (fee_refund not double-counted)
    expect(pl.operationalSurplusPaise).toBe(3500000); // ₹35,000
  });

  it("enforces cumulative refundable balance across multiple partial refunds", () => {
    const payment: MockPayment = { id: "FPY_2", amountPaise: 100000, status: "posted" }; // ₹1,000
    const existing: MockRefund[] = [
      {
        id: "FRF_2",
        originalPaymentId: "FPY_2",
        amountPaise: 40000, // ₹400
        paymentMethod: "upi",
        status: "processed",
        createdAt: "2026-12-10T10:00:00.000Z",
      },
      {
        id: "FRF_3",
        originalPaymentId: "FPY_2",
        amountPaise: 30000, // ₹300
        paymentMethod: "bank_transfer",
        status: "processed",
        createdAt: "2026-12-11T10:00:00.000Z",
      },
    ];

    expect(computeRefundablePaise(payment, existing)).toBe(30000); // ₹300 remaining
  });

  it("ignores cancelled and failed refunds in both refundable balance and P&L", () => {
    const payment: MockPayment = { id: "FPY_3", amountPaise: 100000, status: "posted" };
    const refunds: MockRefund[] = [
      {
        id: "FRF_4",
        originalPaymentId: "FPY_3",
        amountPaise: 50000,
        paymentMethod: "cash",
        status: "cancelled",
        createdAt: "2026-12-12T10:00:00.000Z",
      },
      {
        id: "FRF_5",
        originalPaymentId: "FPY_3",
        amountPaise: 50000,
        paymentMethod: "upi",
        status: "failed",
        createdAt: "2026-12-12T11:00:00.000Z",
      },
    ];

    expect(computeRefundablePaise(payment, refunds)).toBe(100000);
    const pl = computeProfitLossSummary({
      payments: [payment],
      refunds,
      ledgerEntries: [],
    });
    expect(pl.postedRefundsPaise).toBe(0);
    expect(pl.netFeeCollectionsPaise).toBe(100000);
  });

  it("filters refunds accurately by date range", () => {
    const payments: MockPayment[] = [
      { id: "FPY_4", amountPaise: 200000, status: "posted" },
    ];
    const refunds: MockRefund[] = [
      {
        id: "FRF_6",
        originalPaymentId: "FPY_4",
        amountPaise: 50000,
        paymentMethod: "cash",
        status: "processed",
        createdAt: "2026-11-30T10:00:00.000Z",
      },
      {
        id: "FRF_7",
        originalPaymentId: "FPY_4",
        amountPaise: 25000,
        paymentMethod: "upi",
        status: "processed",
        createdAt: "2026-12-13T10:00:00.000Z",
      },
    ];

    const decPl = computeProfitLossSummary({
      payments,
      refunds,
      ledgerEntries: [],
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    expect(decPl.postedRefundsPaise).toBe(25000);
  });
});
