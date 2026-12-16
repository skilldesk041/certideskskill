import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { hashDirectLoginToken } from "../src/services/student-direct-login.service";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
} from "../src/services/institute-finance.service";
import { computeMonthlyDueBreakdown } from "../src/lib/finance/monthly-dues";
import type { StudentFeePlanRecord } from "../src/types/academic";

describe("Enterprise 10-Point Upgrade", () => {
  it("hashes student direct-login tokens with SHA-256 and never stores raw token", () => {
    const raw = "abcdef1234567890abcdef1234567890";
    const h1 = hashDirectLoginToken(raw);
    const h2 = hashDirectLoginToken(raw);
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
    expect(h1).not.toBe(raw);
  });

  it("defines all required default income and expense categories", () => {
    expect(DEFAULT_INCOME_CATEGORIES).toEqual([
      "Admission Fee",
      "Course Fee",
      "Examination Fee",
      "Registration Fee",
      "Certificate Fee",
      "Other Income",
    ]);
    expect(DEFAULT_EXPENSE_CATEGORIES).toEqual([
      "Rent",
      "Staff Salary",
      "Electricity",
      "Water",
      "Internet/WiFi",
      "Stationery",
      "Maintenance",
      "Equipment",
      "Marketing",
      "Other Expenses",
    ]);
  });

  it("starts monthly installments from selected feeStartMonth and computes Due & Overdue accurately", () => {
    const plan: StudentFeePlanRecord = {
      id: "FPL_TEST",
      instituteId: "INS_1",
      studentId: "STU_1",
      studentCode: "STU001",
      studentName: "Aarav",
      courseName: "ADCA",
      totalFeePaise: 630000,
      discountPaise: 0,
      paidPaise: 30000,
      pendingPaise: 600000,
      monthlyFeePaise: 50000,
      durationMonths: 12,
      admissionFeePaise: 30000,
      startDate: "2026-10-01",
      createdAt: "2026-09-15T00:00:00Z",
      updatedAt: "2026-09-15T00:00:00Z",
    };

    const breakdown = computeMonthlyDueBreakdown(plan, new Date("2026-12-16T00:00:00Z"));
    expect(breakdown.installments[0]?.label).toBe("Admission Fee");
    expect(breakdown.installments[0]?.status).toBe("PAID");
    expect(breakdown.installments[1]?.monthKey).toBe("2026-10");
    expect(breakdown.installments[1]?.status).toBe("OVERDUE");
    expect(breakdown.installments[2]?.monthKey).toBe("2026-11");
    expect(breakdown.installments[2]?.status).toBe("OVERDUE");
    expect(breakdown.installments[3]?.monthKey).toBe("2026-12");
    expect(breakdown.installments[3]?.status).toBe("DUE");
    expect(breakdown.overduePaise).toBe(100000);
    expect(breakdown.dueThisMonthPaise).toBe(50000);
    expect(breakdown.overallStatus).toBe("OVERDUE");
  });
});
