import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { allocateMarksByTargetPercentage } from "../src/lib/utils/marks";
import { computeCourseCountdown } from "../src/lib/utils/course-countdown";
import { isValidUpiId } from "../src/services/institute-ops.service";
import { isStudyMaterialVisibleToStudent } from "../src/services/study-material.service";

describe("Student Portal & Academic Upgrade", () => {
  it("allocates different subject-wise theory and practical marks within +/-1% of target", () => {
    const subjects = [
      { subjectName: "Computer Fundamentals", theoryMax: 70, labMax: 30 },
      { subjectName: "MS Office", theoryMax: 70, labMax: 30 },
      { subjectName: "Internet & Email", theoryMax: 70, labMax: 30 },
      { subjectName: "DTP", theoryMax: 70, labMax: 30 },
      { subjectName: "Tally Prime", theoryMax: 70, labMax: 30 },
      { subjectName: "Web Design", theoryMax: 70, labMax: 30 },
    ];

    const res1 = allocateMarksByTargetPercentage(subjects, 91);
    const res2 = allocateMarksByTargetPercentage(subjects, 91);
    expect(res1.ok).toBe(true);
    expect(res2.ok).toBe(true);
    if (!res1.ok || !res2.ok) return;

    // Reproducible
    expect(res1.rows).toEqual(res2.rows);
    // Within +/- 1%
    expect(Math.abs(res1.actualPercentage - 91)).toBeLessThanOrEqual(1);

    // Distinct subject totals (not all identical)
    const totals = res1.rows.map((r) => Number(r.theoryObtained) + Number(r.labObtained));
    expect(new Set(totals).size).toBeGreaterThan(1);

    // Within configured limits
    for (const r of res1.rows) {
      expect(Number(r.theoryObtained)).toBeGreaterThanOrEqual(0);
      expect(Number(r.theoryObtained)).toBeLessThanOrEqual(r.theoryMax);
      expect(Number(r.labObtained)).toBeGreaterThanOrEqual(0);
      expect(Number(r.labObtained)).toBeLessThanOrEqual(r.labMax);
    }
  });

  it("validates institute UPI IDs accurately", () => {
    expect(isValidUpiId("sbci@upi")).toBe(true);
    expect(isValidUpiId("institute.pay@okaxis")).toBe(true);
    expect(isValidUpiId("invalid-upi")).toBe(false);
    expect(isValidUpiId("@okicici")).toBe(false);
    expect(isValidUpiId("sbci@")).toBe(false);
  });

  it("enforces course-wise and institute-wise study material visibility", () => {
    const adcaMaterial = {
      instituteId: "INS-1",
      status: "active" as const,
      courseId: "CRS-ADCA",
      courseName: "ADCA",
    };
    const allCoursesMaterial = {
      instituteId: "INS-1",
      status: "active" as const,
      courseId: null,
      courseName: "All Courses",
    };

    const adcaStudent = {
      instituteId: "INS-1",
      courseId: "CRS-ADCA",
      courseName: "ADCA",
    };
    const cccStudent = {
      instituteId: "INS-1",
      courseId: "CRS-CCC",
      courseName: "CCC",
    };
    const otherInstStudent = {
      instituteId: "INS-2",
      courseId: "CRS-ADCA",
      courseName: "ADCA",
    };

    expect(isStudyMaterialVisibleToStudent(adcaMaterial, adcaStudent)).toBe(true);
    expect(isStudyMaterialVisibleToStudent(adcaMaterial, cccStudent)).toBe(false);
    expect(isStudyMaterialVisibleToStudent(adcaMaterial, otherInstStudent)).toBe(false);
    expect(isStudyMaterialVisibleToStudent(allCoursesMaterial, cccStudent)).toBe(true);
    expect(isStudyMaterialVisibleToStudent(allCoursesMaterial, otherInstStudent)).toBe(
      false
    );
  });

  it("computes course completion countdown accurately without negative values", () => {
    const past = computeCourseCountdown(
      { sessionFromDate: "2024-01-01", sessionToDate: "2024-12-31" },
      Date.parse("2025-02-01T00:00:00Z")
    );
    expect(past.isCompleted).toBe(true);
    expect(past.days).toBe(0);
    expect(past.hours).toBe(0);
    expect(past.minutes).toBe(0);
    expect(past.seconds).toBe(0);

    const future = computeCourseCountdown(
      { sessionFromDate: "2026-01-01", sessionToDate: "2026-12-31" },
      Date.parse("2026-12-01T00:00:00Z")
    );
    expect(future.isCompleted).toBe(false);
    expect(future.days).toBeGreaterThan(0);
  });
});
