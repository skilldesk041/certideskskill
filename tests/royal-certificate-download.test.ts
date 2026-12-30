import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRoyalAcademicTemplate, ROYAL_DEMO_VALUES } from "@/lib/pdf/royal-academic";
import { GET } from "@/app/api/institute/certificates/[id]/pdf/route";

const mocks = vi.hoisted(() => ({
  collection: vi.fn(),
  getAll: vi.fn(),
  institute: vi.fn(),
  render: vi.fn(),
  press: vi.fn(),
  studentReads: vi.fn(),
}));

vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => ({ collection: mocks.collection, getAll: mocks.getAll }),
}));
vi.mock("@/lib/firebase/firestore", () => ({ studentsCollection: mocks.studentReads }));
vi.mock("@/config/env.server", () => ({
  getServerEnv: () => ({ APP_BASE_URL: "https://current.example.test" }),
}));
vi.mock("@/lib/security/session", () => ({
  requireSessionUser: async () => ({ role: "institute_admin" }),
  AuthError: class extends Error {},
}));
vi.mock("@/lib/security/tenant", () => ({ resolveAuthorizedInstitute: mocks.institute }));
vi.mock("@/services/template-studio.service", () => ({
  getCurrentCertificateTemplate: async () => ({
    ...buildRoyalAcademicTemplate(),
    name: "Latest published",
  }),
  getCertificateTemplateById: vi.fn(),
}));
vi.mock("@/services/certificate-print-data", () => ({
  CERTIFICATE_PRINT_SNAPSHOTS: "certificate_print_snapshots",
  buildCertificatePrintData: vi.fn(),
}));
vi.mock("@/lib/pdf/renderer", () => ({
  renderCertificatePdfBuffer: mocks.render,
  renderBulkCertificatesPdfBuffer: vi.fn(),
}));
vi.mock("@/lib/pdf/certificate-press", () => ({
  exportCertificatePress: mocks.press,
  getCertificatePressCapabilities: vi.fn(),
}));
vi.mock("@/services/audit.service", () => ({ recordAuditLog: vi.fn() }));
vi.mock("@/lib/utils/api-response", () => ({
  jsonError: (status: number, code: string) => Response.json({ code }, { status }),
  handleApiError: (error: unknown) => {
    throw error;
  },
}));

describe("issued Royal Academic downloads", () => {
  const certificate = {
    id: "cert",
    instituteId: "institute",
    instituteName: "Original Institute",
    studentName: "Issued Student",
    courseName: "Diploma",
    studentId: "student",
    verificationId: "VER_TEST",
    templateId: "royal_academic",
    status: "issued",
  };
  const saved = {
    instituteId: "institute",
    template: buildRoyalAcademicTemplate(),
    placeholders: {
      ...ROYAL_DEMO_VALUES,
      institute_name: "Original Institute",
      student_name: "Issued Student",
    },
    verifyUrl: "https://original.example.test/verify/certificate/VER_TEST",
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.institute.mockResolvedValue({ id: "institute", name: "Renamed Institute" });
    mocks.render.mockResolvedValue(new TextEncoder().encode("%PDF-fixture"));
    mocks.collection.mockImplementation((name: string) => ({
      doc: () => ({
        get: async () => ({
          exists: true,
          data: () => (name === "certificates" ? certificate : saved),
        }),
      }),
    }));
  });

  const download = () =>
    GET(
      new NextRequest(
        "https://current.example.test/api/institute/certificates/cert/pdf?download=1"
      ),
      {
        params: Promise.resolve({ id: "cert" }),
      }
    );

  it("renders the current design with issued verification and student data", async () => {
    const response = await download();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(mocks.render).toHaveBeenCalledWith({
      template: expect.objectContaining({ name: "Latest published" }),
      placeholders: saved.placeholders,
      verifyUrl: saved.verifyUrl,
    });
    expect(mocks.studentReads).not.toHaveBeenCalled();
  });

  it("denies cross-institute requests before reading the snapshot", async () => {
    mocks.institute.mockResolvedValue({ id: "other-institute" });
    expect((await download()).status).toBe(403);
    expect(mocks.collection).not.toHaveBeenCalledWith("certificate_print_snapshots");
    expect(mocks.render).not.toHaveBeenCalled();
  });

  it("rejects an entire professional print batch if one certificate is from another institute", async () => {
    mocks.getAll.mockResolvedValue([
      { exists: true, data: () => certificate },
      {
        exists: true,
        data: () => ({
          ...certificate,
          id: "other-cert",
          instituteId: "other-institute",
        }),
      },
    ]);
    const response = await GET(
      new NextRequest(
        "https://current.example.test/api/institute/certificates/cert/pdf?press=1&bulkIds=cert,other-cert"
      ),
      { params: Promise.resolve({ id: "cert" }) }
    );
    expect(response.status).toBe(404);
    expect(mocks.press).not.toHaveBeenCalled();
  });
});
