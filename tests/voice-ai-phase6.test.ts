import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  buildMinimalStudentContext,
  computeAuthoritativeFeeSummary,
  evaluateCommunicationEligibility,
  invalidateVoiceAiCache,
} from "@/services/voice-ai-integration.service";
import type { StudentFeePlanRecord, FeePaymentRecord } from "@/types/academic";
import type { StudentRecord } from "@/types/domain";
import type { FeeRefundRecord } from "@/types/finance";

function makeStudent(overrides: Partial<StudentRecord> = {}): StudentRecord {
  return {
    id: "STU_1",
    studentCode: "CD-001",
    instituteId: "INST_A",
    uid: "uid_1",
    fullName: "Aarav Sharma",
    email: "private@example.com",
    phone: "9999999999",
    guardianName: "Rajesh Sharma",
    guardianPhone: "8888888888",
    idProofNumber: "SENSITIVE-ID-1234",
    courseName: "Full Stack",
    batchName: "Morning A",
    status: "active",
    studentType: "regular",
    mustChangePassword: false,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

function makePlan(overrides: Partial<StudentFeePlanRecord> = {}): StudentFeePlanRecord {
  return {
    id: "FPL_1",
    instituteId: "INST_A",
    studentId: "STU_1",
    studentCode: "CD-001",
    studentName: "Aarav Sharma",
    courseName: "Full Stack",
    totalFeePaise: 1200000,
    discountPaise: 200000,
    paidPaise: 300000,
    pendingPaise: 700000,
    durationMonths: 3,
    monthlyFeePaise: 400000,
    feeStartMonth: "2026-10",
    startDate: "2026-10-01",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Phase 6 CertiDesk Voice AI Integration", () => {
  it("projects minimal student context without leaking sensitive fields", () => {
    const ctx = buildMinimalStudentContext(makeStudent());
    expect(ctx.studentId).toBe("STU_1");
    expect(ctx.hasAuthorizedAdultContact).toBe(true);
    expect("idProofNumber" in ctx).toBe(false);
    expect("email" in ctx).toBe(false);
    expect("phone" in ctx).toBe(false);
  });

  it("reuses authoritative fee calculations including discounts, payments, and refunds", () => {
    const refunds = [{ amountPaise: 50000 } as FeeRefundRecord];
    const payments = [
      { id: "PAY_1", amountPaise: 300000, createdAt: "2026-11-05T00:00:00.000Z" } as FeePaymentRecord,
    ];
    const summary = computeAuthoritativeFeeSummary({
      plan: makePlan(),
      refunds,
      payments,
      nowDate: new Date("2026-12-31T00:00:00.000Z"),
    });
    expect(summary.authoritativeSource).toBe("student_fee_plans");
    expect(summary.currency).toBe("INR");
    expect(summary.totalCourseFeePaise).toBe(1200000);
    expect(summary.discountPaise).toBe(200000);
    expect(summary.paidPaise).toBe(300000);
    expect(summary.refundedPaise).toBe(50000);
    expect(summary.remainingPaise).toBe(700000);
    expect(summary.overduePaise).toBeGreaterThan(0);
    expect(summary.latestPayment?.status).toBe("refunded");
  });

  it("enforces eligibility rules for dropped, completed, opted-out, missing consent, disputes", () => {
    const feeSummary = { overduePaise: 500000, remainingPaise: 500000, overallStatus: "OVERDUE" as const };
    const grantedConsent = {
      consentStatus: "granted" as const,
      optedOut: false,
      wrongNumber: false,
      contactVerified: true,
    };

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent(),
        feeSummary,
        consent: grantedConsent,
      }).eligible
    ).toBe(true);

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent({ status: "dropped" }),
        feeSummary,
        consent: grantedConsent,
      }).category
    ).toBe("status_excluded");

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent({ status: "completed" }),
        feeSummary,
        consent: grantedConsent,
      }).eligible
    ).toBe(false);

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent(),
        feeSummary,
        consent: { ...grantedConsent, optedOut: true },
      }).category
    ).toBe("opted_out");

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent(),
        feeSummary,
        consent: null,
      }).category
    ).toBe("consent_missing");

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent(),
        feeSummary,
        consent: grantedConsent,
        hasActiveDispute: true,
      }).category
    ).toBe("fee_dispute");

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent({ guardianPhone: "" }),
        feeSummary,
        consent: grantedConsent,
      }).category
    ).toBe("recipient_verification_required");

    expect(
      evaluateCommunicationEligibility({
        student: makeStudent(),
        feeSummary: { overduePaise: 0, remainingPaise: 0, overallStatus: "PAID" },
        consent: grantedConsent,
      }).category
    ).toBe("no_overdue_balance");
  });

  it("invalidates cache cleanly", () => {
    invalidateVoiceAiCache("INST_A", "STU_1");
    invalidateVoiceAiCache();
  });
});
