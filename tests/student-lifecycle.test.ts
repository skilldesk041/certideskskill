import { describe, expect, it } from "vitest";
import {
  computeAcademicProgress,
  computeFeeWaiverImpact,
  formatBatchLabel,
  isFollowUpOverdue,
  isStudentEligibleForReactivation,
  isStudentOccupyingSeat,
  normalizeStudentTags,
  STUDENT_STATUS_META,
  STUDENT_TYPE_OPTIONS,
  validateStatusTransition,
} from "@/lib/students/lifecycle";

describe("Student Lifecycle Management helpers", () => {
  it("supports all required statuses and independent student types", () => {
    for (const st of [
      "active",
      "on_leave",
      "dropped",
      "completed",
      "suspended",
      "inactive",
      "cancelled",
    ] as const) {
      expect(STUDENT_STATUS_META[st]).toBeDefined();
      expect(STUDENT_STATUS_META[st].label.length).toBeGreaterThan(0);
    }

    const types = STUDENT_TYPE_OPTIONS.map((t) => t.value);
    expect(types).toEqual(["regular", "certificate_only", "private", "online", "hybrid"]);
  });

  it("validates status transitions cleanly", () => {
    expect(validateStatusTransition("active", "on_leave").valid).toBe(true);
    expect(validateStatusTransition("active", "dropped").valid).toBe(true);
    expect(validateStatusTransition("active", "completed").valid).toBe(true);
    expect(validateStatusTransition("dropped", "active").valid).toBe(true);
    expect(validateStatusTransition("deleted", "active").valid).toBe(false);
    expect(validateStatusTransition("active", "deleted").valid).toBe(false);
  });

  it("identifies reactivation-eligible statuses accurately", () => {
    expect(isStudentEligibleForReactivation("dropped")).toBe(true);
    expect(isStudentEligibleForReactivation("inactive")).toBe(true);
    expect(isStudentEligibleForReactivation("suspended")).toBe(true);
    expect(isStudentEligibleForReactivation("on_leave")).toBe(true);
    expect(isStudentEligibleForReactivation("cancelled")).toBe(true);
    expect(isStudentEligibleForReactivation("disabled")).toBe(true);
    expect(isStudentEligibleForReactivation("active")).toBe(false);
    expect(isStudentEligibleForReactivation("deleted")).toBe(false);
  });

  it("calculates batch seat occupancy correctly for drop, leave, and suspend", () => {
    expect(isStudentOccupyingSeat("active")).toBe(true);
    expect(isStudentOccupyingSeat("dropped")).toBe(false);
    expect(isStudentOccupyingSeat("completed")).toBe(false);
    expect(isStudentOccupyingSeat("cancelled")).toBe(false);
    expect(isStudentOccupyingSeat("inactive")).toBe(false);
    expect(isStudentOccupyingSeat("suspended", true)).toBe(true);
    expect(isStudentOccupyingSeat("suspended", false)).toBe(false);
    expect(isStudentOccupyingSeat("on_leave", true)).toBe(true);
    expect(isStudentOccupyingSeat("on_leave", false)).toBe(false);
  });

  it("fixes duplicate batch timing in profile headers", () => {
    expect(formatBatchLabel("Morning Batch (09:00-10:00)", "09:00-10:00")).toBe(
      "Morning Batch (09:00-10:00)"
    );
    expect(formatBatchLabel("Morning Batch", "09:00 - 10:00")).toBe(
      "Morning Batch · 09:00 - 10:00"
    );
    expect(formatBatchLabel("Evening Batch", "")).toBe("Evening Batch");
  });

  it("separates academic progress from elapsed course duration", () => {
    const empty = computeAcademicProgress("active", [], []);
    expect(empty.hasReliableData).toBe(false);
    expect(empty.percentage).toBeNull();

    const withMarks = computeAcademicProgress(
      "active",
      [
        { published: true, revoked: false, totalObtained: 80, totalMax: 100 },
        { published: false, revoked: false, totalObtained: 10, totalMax: 100 },
      ],
      []
    );
    expect(withMarks.hasReliableData).toBe(true);
    expect(withMarks.percentage).toBe(80);

    const completed = computeAcademicProgress("completed", [], [{ status: "issued" }]);
    expect(completed.hasReliableData).toBe(true);
    expect(completed.percentage).toBe(100);
  });

  it("validates fee waiver impact without allowing overpayment/negative balance", () => {
    expect(computeFeeWaiverImpact(50000, 20000)).toEqual({
      valid: true,
      appliedPaise: 20000,
      remainingPaise: 30000,
    });
    expect(computeFeeWaiverImpact(50000, 50000)).toEqual({
      valid: true,
      appliedPaise: 50000,
      remainingPaise: 0,
    });
    expect(computeFeeWaiverImpact(50000, 60000).valid).toBe(false);
    expect(computeFeeWaiverImpact(50000, 0).valid).toBe(false);
    expect(computeFeeWaiverImpact(50000, -100).valid).toBe(false);
  });

  it("normalizes student tags cleanly (dedupe + trim + cap)", () => {
    expect(
      normalizeStudentTags([" Scholarship ", "scholarship", "Morning", "", "  "])
    ).toEqual(["Scholarship", "Morning"]);
    expect(
      normalizeStudentTags(Array.from({ length: 20 }, (_, i) => `Tag ${i}`))
    ).toHaveLength(12);
  });

  it("detects overdue follow-ups ignoring completed notes", () => {
    const now = new Date("2026-12-21T06:00:00Z");
    expect(isFollowUpOverdue("2026-12-20", "pending", now)).toBe(true);
    expect(isFollowUpOverdue("2026-12-20", "completed", now)).toBe(false);
    expect(isFollowUpOverdue("2026-12-22", "pending", now)).toBe(false);
    expect(isFollowUpOverdue(null, "pending", now)).toBe(false);
  });
});
