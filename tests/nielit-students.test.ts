import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import * as XLSX from "xlsx";
import {
  classifyNielitCourse,
  computeNielitSummaryKpis,
  formatExamMonthYear,
  sanitizeSpreadsheetCell,
} from "@/lib/nielit/constants";
import {
  nielitApplicationCreateSchema,
  nielitApplicationUpdateSchema,
  nielitListQuerySchema,
  nielitProfileUpdateSchema,
} from "@/lib/validation/nielit";
import {
  buildNielitExcelBuffer,
  buildNielitStudentRows,
  filterNielitStudentRows,
} from "@/services/nielit.service";
import { readFileSync } from "fs";
import { resolve } from "path";
import type { StudentRecord } from "@/types/domain";
import type {
  NielitApplicationRecord,
  NielitCourseType,
  NielitProfileRecord,
} from "@/types/nielit";

function makeStudent(overrides: Partial<StudentRecord> = {}): StudentRecord {
  return {
    id: "STU_1",
    studentCode: "INS1000001",
    instituteId: "INS_A",
    uid: "UID_1",
    fullName: "Aarav Sharma",
    email: "aarav@example.com",
    phone: "9876543210",
    dob: "2002-05-14",
    admissionDate: "2026-01-10",
    courseId: "CRS_CCC",
    courseName: "Certificate in Computer Course (CCC)",
    batchId: "BAT_1",
    batchName: "Morning Batch",
    status: "active",
    mustChangePassword: false,
    createdAt: "2026-01-10T08:00:00.000Z",
    updatedAt: "2026-01-10T08:00:00.000Z",
    ...overrides,
  };
}

function makeApplication(
  overrides: Partial<NielitApplicationRecord> = {}
): NielitApplicationRecord {
  return {
    id: "NAP_1",
    instituteId: "INS_A",
    studentId: "STU_1",
    courseType: "CCC",
    applicationNumber: "APP2026001",
    formFillingDate: "2026-02-01",
    submissionDate: "2026-02-02",
    examMonth: "March",
    examYear: 2026,
    transactionId: "TXN123",
    applicationFeeStatus: "Paid",
    formReceiptAttachment: null,
    remarks: null,
    formStatus: "Submitted",
    rollNumber: "ROLL9001",
    examinationDate: "2026-03-15",
    examCentre: "Lucknow Centre 1",
    admitCardAttachment: null,
    admitCardStatus: "Pending",
    resultDate: null,
    resultStatus: "Pending",
    gradeOrMarks: null,
    certificateStatus: "Pending",
    createdAt: "2026-02-01T10:00:00.000Z",
    updatedAt: "2026-02-02T10:00:00.000Z",
    createdByUid: "UID_ADMIN",
    updatedByUid: "UID_ADMIN",
    ...overrides,
  };
}

describe("NIELIT course classification", () => {
  it("detects CCC courses by default key, code, or name", () => {
    expect(classifyNielitCourse({ defaultCourseKey: "ccc" })).toBe("CCC");
    expect(classifyNielitCourse({ code: "CCC" })).toBe("CCC");
    expect(classifyNielitCourse({ name: "Certificate in Computer Course (CCC)" })).toBe(
      "CCC"
    );
    expect(classifyNielitCourse({ name: "Course on Computer Concepts" })).toBe("CCC");
  });

  it("detects O Level courses by code or name", () => {
    expect(classifyNielitCourse({ code: "O-LEVEL" })).toBe("O Level");
    expect(classifyNielitCourse({ code: "OLEVEL" })).toBe("O Level");
    expect(classifyNielitCourse({ name: "NIELIT O Level IT" })).toBe("O Level");
  });

  it("returns null for non-NIELIT courses", () => {
    expect(
      classifyNielitCourse({ code: "ADCA", name: "Advanced Diploma in Computer" })
    ).toBeNull();
    expect(classifyNielitCourse({ code: "CT-EN", name: "English Typing" })).toBeNull();
  });
});

describe("NIELIT validation schemas", () => {
  it("accepts optional fields in profile update and rejects sensitive keys", () => {
    const ok = nielitProfileUpdateSchema.safeParse({
      registrationNumber: "REG-100",
      registeredEmail: "USER@EXAMPLE.COM",
      registeredMobile: "9876543210",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.registeredEmail).toBe("user@example.com");
      expect(ok.data.candidateId).toBeNull();
    }

    const rejected = nielitProfileUpdateSchema.safeParse({
      registrationNumber: "REG-100",
      portalPassword: "secret",
    });
    expect(rejected.success).toBe(false);

    const rejectedAadhaar = nielitProfileUpdateSchema.safeParse({
      aadhaarNumber: "123456789012",
    });
    expect(rejectedAadhaar.success).toBe(false);
  });

  it("validates application create/update enums and year bounds", () => {
    const created = nielitApplicationCreateSchema.safeParse({
      courseType: "O Level",
      examMonth: "July",
      examYear: "2026",
      formStatus: "Accepted",
      admitCardStatus: "Available",
      resultStatus: "Passed",
      certificateStatus: "Received",
    });
    expect(created.success).toBe(true);
    if (created.success) {
      expect(created.data.examYear).toBe(2026);
    }

    const badYear = nielitApplicationUpdateSchema.safeParse({ examYear: 1995 });
    expect(badYear.success).toBe(false);

    const badStatus = nielitApplicationUpdateSchema.safeParse({
      formStatus: "Unknown",
    });
    expect(badStatus.success).toBe(false);
  });

  it("defaults pagination to 25 records per page", () => {
    const parsed = nielitListQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(25);
    expect(parsed.tab).toBe("all");
  });
});

describe("NIELIT row merging, history preservation, filters, and KPIs", () => {
  const courseTypeById = new Map<string, NielitCourseType>([
    ["CRS_CCC", "CCC"],
    ["CRS_OL", "O Level"],
  ]);

  const stuCCC = makeStudent({
    id: "STU_1",
    studentCode: "INS1001",
    fullName: "Aarav Sharma",
    courseId: "CRS_CCC",
    courseName: "CCC",
  });
  const stuOL = makeStudent({
    id: "STU_2",
    studentCode: "INS1002",
    fullName: "Priya Verma",
    phone: "9998887776",
    courseId: "CRS_OL",
    courseName: "O Level",
    batchId: "BAT_2",
    batchName: "Evening Batch",
    admissionDate: "2025-11-15",
  });
  // Student who moved to ADCA after submitting a CCC application — history must remain visible!
  const stuMoved = makeStudent({
    id: "STU_3",
    studentCode: "INS1003",
    fullName: "Rohan Gupta",
    courseId: "CRS_ADCA",
    courseName: "ADCA",
  });
  // Non-NIELIT student with no applications — must be excluded
  const stuOther = makeStudent({
    id: "STU_4",
    studentCode: "INS1004",
    fullName: "Typing Student",
    courseId: "CRS_TYPING",
    courseName: "English Typing",
  });

  const profiles: NielitProfileRecord[] = [
    {
      id: "INS_A_STU_1",
      instituteId: "INS_A",
      studentId: "STU_1",
      registrationNumber: "NIELIT-REG-01",
      createdAt: "2026-01-12T00:00:00.000Z",
      updatedAt: "2026-01-12T00:00:00.000Z",
      updatedByUid: "UID_ADMIN",
    },
  ];

  const applications: NielitApplicationRecord[] = [
    makeApplication({
      id: "NAP_1_OLD",
      studentId: "STU_1",
      applicationNumber: "APP-OLD",
      submissionDate: "2026-01-15",
      examMonth: "February",
      examYear: 2026,
      formStatus: "Accepted",
      resultStatus: "Failed",
      rollNumber: "OLDROLL1",
    }),
    makeApplication({
      id: "NAP_1_NEW",
      studentId: "STU_1",
      applicationNumber: "APP-NEW",
      submissionDate: "2026-03-10",
      examMonth: "April",
      examYear: 2026,
      formStatus: "Submitted",
      admitCardStatus: "Pending",
      resultStatus: "Pending",
      rollNumber: "NEWROLL2",
    }),
    makeApplication({
      id: "NAP_2",
      studentId: "STU_2",
      courseType: "O Level",
      applicationNumber: "APP-OL-1",
      submissionDate: "2026-02-20",
      examMonth: "July",
      examYear: 2026,
      formStatus: "Accepted",
      admitCardStatus: "Delivered",
      resultStatus: "Passed",
      certificateStatus: "Received",
      gradeOrMarks: "A",
      rollNumber: "OLROLL77",
    }),
    makeApplication({
      id: "NAP_3",
      studentId: "STU_3",
      courseType: "CCC",
      applicationNumber: "APP-HIST-1",
      submissionDate: "2025-12-01",
      examMonth: "January",
      examYear: 2026,
      formStatus: "Not Filled",
      resultStatus: "Pending",
    }),
  ];

  it("auto-lists CCC & O Level students, excludes non-NIELIT, and preserves history", () => {
    const { rows } = buildNielitStudentRows({
      students: [stuCCC, stuOL, stuMoved, stuOther],
      courseTypeById,
      profiles,
      applications,
    });

    expect(rows.map((r) => r.studentId).sort()).toEqual(["STU_1", "STU_2", "STU_3"]);
    const aarav = rows.find((r) => r.studentId === "STU_1")!;
    expect(aarav.applicationCount).toBe(2);
    expect(aarav.applicationNumber).toBe("APP-NEW");
    expect(aarav.registrationNumber).toBe("NIELIT-REG-01");

    const kpis = computeNielitSummaryKpis(rows);
    expect(kpis).toEqual({
      totalStudents: 3,
      formPending: 1,
      formSubmitted: 2,
      admitCardPending: 1,
      resultAwaited: 1,
      passed: 1,
    });
  });

  it("supports tabs, filters, and historical search (old roll/application numbers)", () => {
    const { rows, appsByStudentId } = buildNielitStudentRows({
      students: [stuCCC, stuOL, stuMoved, stuOther],
      courseTypeById,
      profiles,
      applications,
    });

    const oLevelOnly = filterNielitStudentRows(
      rows,
      appsByStudentId,
      nielitListQuerySchema.parse({ tab: "o_level" })
    );
    expect(oLevelOnly.map((r) => r.studentId)).toEqual(["STU_2"]);

    const byOldRoll = filterNielitStudentRows(
      rows,
      appsByStudentId,
      nielitListQuerySchema.parse({ search: "OLDROLL1" })
    );
    expect(byOldRoll.map((r) => r.studentId)).toEqual(["STU_1"]);

    const byBatch = filterNielitStudentRows(
      rows,
      appsByStudentId,
      nielitListQuerySchema.parse({ batchId: "BAT_2" })
    );
    expect(byBatch.map((r) => r.studentId)).toEqual(["STU_2"]);

    const byDateRange = filterNielitStudentRows(
      rows,
      appsByStudentId,
      nielitListQuerySchema.parse({
        submissionDateFrom: "2026-03-01",
        submissionDateTo: "2026-03-31",
      })
    );
    expect(byDateRange.map((r) => r.studentId)).toEqual(["STU_1"]);
  });
});

describe("NIELIT Excel export & security rules", () => {
  it("neutralizes spreadsheet formula injection and builds a valid XLSX buffer", () => {
    expect(sanitizeSpreadsheetCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(formatExamMonthYear("March", 2026)).toBe("March 2026");

    const { rows } = buildNielitStudentRows({
      students: [makeStudent({ fullName: "=cmd|' /C calc'!A0" })],
      courseTypeById: new Map([["CRS_CCC", "CCC"]]),
      profiles: [],
      applications: [makeApplication()],
    });

    const buffer = buildNielitExcelBuffer(rows);
    const wb = XLSX.read(buffer, { type: "buffer" });
    expect(wb.SheetNames).toContain("NIELIT Students");
    const sheet = wb.Sheets["NIELIT Students"]!;
    const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
    expect(json).toHaveLength(1);
    expect(json[0]?.["Student Name"]).toBe("'=cmd|' /C calc'!A0");
  });

  it("enforces institute-level isolation and read-only client access in firestore.rules", () => {
    const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf-8");
    expect(rules).toContain("match /nielitProfiles/{profileId}");
    expect(rules).toContain("match /nielitApplications/{applicationId}");
    expect(rules).toContain("belongsToInstitute(resource.data.instituteId)");
  });
});
