import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/institute/finance/collect/route";
import { computeMonthlyDueBreakdown } from "@/lib/finance/monthly-dues";
import { collectInstituteFee } from "@/services/institute-finance.service";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/security/session", () => ({
  AuthError: class extends Error {},
  requireSessionUser: vi.fn().mockResolvedValue({ uid: "collector" }),
}));

vi.mock("@/services/wallet.service", () => ({
  InsufficientWalletBalanceError: class extends Error {},
}));

vi.mock("@/services/institute-finance.service", () => ({
  collectInstituteFee: vi.fn().mockResolvedValue({ receipt: { id: "receipt" } }),
}));

describe("fee collection route", () => {
  it.each([7, 120])(
    "forwards all labels for admission and %i months",
    async (durationMonths) => {
      const startDate = "2025-12-01T12:00:00.000Z";
      const totalFeePaise = 100_000 + durationMonths * 40_000;
      const { installments } = computeMonthlyDueBreakdown({
        id: "plan",
        instituteId: "institute",
        studentId: "student",
        studentCode: "STUDENT",
        studentName: "Test Student",
        courseName: "Test Course",
        startDate,
        createdAt: startDate,
        updatedAt: startDate,
        durationMonths,
        admissionFeePaise: 100_000,
        monthlyFeePaise: 40_000,
        totalFeePaise,
        discountPaise: 0,
        paidPaise: 0,
        pendingPaise: totalFeePaise,
      });
      const payload = {
        feePlanId: "plan",
        amountRupees: totalFeePaise / 100,
        method: "cash",
        feePeriod: installments.map(({ label }) => label).join(", "),
        paymentDate: "2026-12-17",
      };

      const response = await POST(
        new NextRequest("http://localhost/api/institute/finance/collect", {
          method: "POST",
          body: JSON.stringify(payload),
        })
      );

      expect(response.status).toBe(201);
      expect(collectInstituteFee).toHaveBeenLastCalledWith({ uid: "collector" }, payload);
    }
  );
});
