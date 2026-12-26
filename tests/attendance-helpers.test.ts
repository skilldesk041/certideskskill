import { describe, expect, it } from "vitest";
import {
  buildAttendanceDocId,
  calculateAttendancePercentage,
  calculateConsecutiveAbsences,
  csvEscape,
  DEFAULT_ATTENDANCE_SETTINGS,
  getBatchAttendanceStatus,
  getDaysInMonth,
  getHolidayForDate,
  isStudentEligibleForAttendance,
  isWeeklyOff,
  summarizeAttendanceRecords,
} from "@/lib/attendance/helpers";

describe("attendance helpers", () => {
  it("excludes certificate-only and deleted students from regular attendance", () => {
    const base = {
      status: "active" as const,
      admissionDate: "2026-01-01",
      createdAt: "2026-01-01T00:00:00.000Z",
      batchId: "b1",
      batchName: "Morning",
    };
    expect(
      isStudentEligibleForAttendance(
        { ...base, studentType: "certificate_only" },
        "2026-05-10"
      )
    ).toBe(false);
    expect(
      isStudentEligibleForAttendance(
        { ...base, deletedAt: "2026-02-01T00:00:00.000Z" },
        "2026-05-10"
      )
    ).toBe(false);
    expect(isStudentEligibleForAttendance(base, "2026-05-10")).toBe(true);
  });

  it("handles enrollment start, completion, and drop dates accurately", () => {
    const student = {
      status: "completed" as const,
      studentType: "regular" as const,
      admissionDate: "2026-01-10",
      completionDate: "2026-06-30",
      createdAt: "2026-01-10T00:00:00.000Z",
      batchId: "b1",
      batchName: "Morning",
    };
    expect(isStudentEligibleForAttendance(student, "2026-01-09")).toBe(false);
    expect(isStudentEligibleForAttendance(student, "2026-03-15")).toBe(true);
    expect(isStudentEligibleForAttendance(student, "2026-06-30")).toBe(true);
    expect(isStudentEligibleForAttendance(student, "2026-07-01")).toBe(false);

    const dropped = {
      ...student,
      status: "dropped" as const,
      statusEffectiveDate: "2026-04-15",
    };
    expect(isStudentEligibleForAttendance(dropped, "2026-04-15")).toBe(true);
    expect(isStudentEligibleForAttendance(dropped, "2026-04-16")).toBe(false);
  });

  it("calculates percentage consistently based on institute settings", () => {
    const counts = { present: 8, absent: 2, leave: 2, late: 2 };
    expect(
      calculateAttendancePercentage(counts, {
        lateCountsAsPresent: true,
        leaveCountsInDenominator: false,
      })
    ).toBeCloseTo(83.3, 1);
    expect(
      calculateAttendancePercentage(counts, {
        lateCountsAsPresent: false,
        leaveCountsInDenominator: false,
      })
    ).toBeCloseTo(66.7, 1);
    expect(
      calculateAttendancePercentage(counts, {
        lateCountsAsPresent: true,
        leaveCountsInDenominator: true,
      })
    ).toBeCloseTo(71.4, 1);
    expect(
      calculateAttendancePercentage(
        { present: 0, absent: 0, leave: 3, late: 0 },
        { lateCountsAsPresent: true, leaveCountsInDenominator: false }
      )
    ).toBeNull();
  });

  it("computes consecutive absences from newest date backwards", () => {
    const records = [
      { date: "2026-12-01", status: "present" as const },
      { date: "2026-12-02", status: "absent" as const },
      { date: "2026-12-03", status: "absent" as const },
      { date: "2026-12-04", status: "absent" as const },
    ];
    expect(calculateConsecutiveAbsences(records)).toBe(3);
  });

  it("identifies weekly offs and custom holidays", () => {
    const settings = {
      ...DEFAULT_ATTENDANCE_SETTINGS,
      customHolidays: [{ date: "2026-01-26", name: "Republic Day" }],
    };
    expect(getHolidayForDate("2026-01-26", settings)?.name).toBe("Republic Day");
    expect(getHolidayForDate("2026-01-27", settings)).toBeNull();
    // 2026-12-27 is Sunday
    expect(isWeeklyOff("2026-12-27", settings)).toBe(true);
    // 2026-12-28 is Monday
    expect(isWeeklyOff("2026-12-28", settings)).toBe(false);
  });

  it("returns accurate batch attendance status", () => {
    expect(
      getBatchAttendanceStatus({
        eligibleCount: 10,
        markedCount: 0,
        isHoliday: true,
        isWeeklyOffDay: false,
      })
    ).toBe("holiday");
    expect(
      getBatchAttendanceStatus({
        eligibleCount: 10,
        markedCount: 0,
        isHoliday: false,
        isWeeklyOffDay: false,
      })
    ).toBe("not_started");
    expect(
      getBatchAttendanceStatus({
        eligibleCount: 10,
        markedCount: 4,
        isHoliday: false,
        isWeeklyOffDay: false,
      })
    ).toBe("partially_marked");
    expect(
      getBatchAttendanceStatus({
        eligibleCount: 10,
        markedCount: 10,
        isHoliday: false,
        isWeeklyOffDay: false,
      })
    ).toBe("completed");
  });

  it("builds deterministic duplicate-proof doc IDs and escapes CSV formula injection", () => {
    expect(buildAttendanceDocId("INS1", "B1", "S1", "2026-12-26")).toBe(
      "INS1_B1_S1_2026-12-26"
    );
    expect(csvEscape("=SUM(A1:A2)")).toBe("\"'=SUM(A1:A2)\"");
    expect(getDaysInMonth("2026-02")).toHaveLength(28);
    expect(
      summarizeAttendanceRecords([
        { status: "present" },
        { status: "absent" },
        { status: "leave" },
        { status: "late" },
      ]).totalMarked
    ).toBe(4);
  });
});
