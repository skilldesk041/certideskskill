import { describe, expect, it, vi } from "vitest";
import QRCode from "qrcode";
import { buildCertificateDocumentHtml } from "@/lib/pdf/certificate-html";
import {
  applyRoyalBranding,
  buildRoyalAcademicTemplate,
  layoutRoyalAcademic,
  royalAcademicMetrics,
  royalRegistrationFields,
  ROYAL_DEMO_VALUES,
} from "@/lib/pdf/royal-academic";
import { validateCertificateBeforeExport } from "@/lib/pdf/certificate-validation";
import { buildCertificatePrintData } from "@/services/certificate-print-data";
import type { InstituteRecord, StudentRecord } from "@/types/domain";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/firestore", () => ({ institutesCollection: vi.fn() }));

const verifyUrl = "https://example.test/verify/certificate/VER_TEST";
const identity = {
  instituteId: "institute",
  instituteName: "Example Institute",
  studentName: "Test Student",
  studentCode: "ST001",
  courseName: "Diploma",
  certificateNumber: "CERT-TEST",
  issuedAt: "2026-12-31T00:00:00Z",
  grade: "A+",
  status: "issued",
} as const;
const institute = {
  id: "institute",
  code: "INTERNAL",
  name: "Example Institute",
  address: "Test Campus",
} as InstituteRecord;
const student = {
  id: "student",
  instituteId: "institute",
  courseId: "course",
  batchName: "Batch A",
  courseName: "Diploma",
  guardianName: "Test Guardian",
  gender: "female",
  sessionFromDate: "2026-01-01",
  sessionToDate: "2026-12-31",
} as StudentRecord;
const marksheet = {
  examId: "DIRECT_TEST",
  examTitle: "Final Exam",
  instituteId: "institute",
  batchName: "Batch A",
  published: true,
  totalMax: 500,
  totalObtained: 420,
  percentage: 84,
  grade: "A",
  result: "PASS",
  createdAt: "2026-12-30T00:00:00Z",
};

function printDb(
  options: { results?: (typeof marksheet)[]; isoVerified?: boolean } = {}
) {
  return {
    collection: (name: string) => ({
      doc: () => ({
        get: async () => ({
          data: () =>
            name === "courses"
              ? {
                  instituteId: "institute",
                  code: "DCA",
                  name: "Diploma",
                  duration: "12 months",
                }
              : {
                  certificateBranding: {
                    isoDetails: "Test ISO Reference",
                    isoVerified: options.isoVerified,
                  },
                },
        }),
      }),
      where: () => ({
        get: async () => ({
          docs: (options.results ?? []).map((data) => ({ data: () => data })),
        }),
      }),
    }),
  } as unknown as FirebaseFirestore.Firestore;
}

describe("Royal Academic certificate", () => {
  it("prints verified settings and actual assigned-course and published marksheet values", async () => {
    const values = await buildCertificatePrintData(
      printDb({ results: [marksheet], isoVerified: true }),
      identity,
      student,
      { institute, verifyUrl }
    );
    expect(values).toMatchObject({
      course_code: "DCA",
      course_duration: "12 months",
      maximum_marks: "500",
      marks_obtained: "420",
      percentage: "84",
      grade: "A",
      course_start_date: "01 Jan 2026",
      course_end_date: "31 Dec 2026",
      institute_registration_number: "",
      iso_certification: "Test ISO Reference",
      verification_url: verifyUrl,
    });
    expect(values.certificate_statement).toContain("Guardian: Test Guardian");
    expect(royalAcademicMetrics(values)).toHaveLength(7);
  });

  it("omits claims and academic results when they cannot be supported", async () => {
    const values = await buildCertificatePrintData(
      printDb({
        results: [
          { ...marksheet, instituteId: "other" },
          { ...marksheet, published: false },
        ],
      }),
      identity,
      student,
      { institute, verifyUrl }
    );
    expect(values.grade).toBe("");
    expect(values.assessment_statement).toBe("");
    expect(royalRegistrationFields(values)).toEqual([]);
    expect(royalAcademicMetrics(values).map(({ label }) => label)).toEqual([
      "Course Code",
      "Course Duration",
      "Academic Session",
    ]);
    const sparse = layoutRoyalAcademic(buildRoyalAcademicTemplate(), values);
    expect(sparse.map(({ id }) => id)).not.toContain("royal-photo");
    expect(sparse.find(({ id }) => id === "royal-institute")?.align).toBe("center");
  });

  it("renders actual verification links and applies branding visibility in the shared print HTML", async () => {
    const template = applyRoyalBranding(buildRoyalAcademicTemplate(), {
      showAcademic: false,
      showPhoto: false,
      showRegistration: false,
      border: "none",
    });
    const placeholders = { ...ROYAL_DEMO_VALUES, verification_url: verifyUrl };
    expect(
      validateCertificateBeforeExport({ template, placeholders, verifyUrl }).valid
    ).toBe(true);
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 480, margin: 4 });
    const html = buildCertificateDocumentHtml({ template, placeholders, qrDataUrl });
    expect(html).toContain("size: 297mm 210mm");
    expect(html).toContain(`href="${verifyUrl}"`);
    expect(html).toContain(qrDataUrl);
    expect(html).not.toContain('alt="Student photograph"');
    expect(html).not.toContain("Maximum Marks");
    expect(html).not.toContain("DEMO REGISTRATION");
    expect(html).not.toContain('id="royal-metal"');
  });
});
