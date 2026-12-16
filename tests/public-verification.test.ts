import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, Map<string, Record<string, unknown>>>();

function getCol(name: string) {
  let c = store.get(name);
  if (!c) {
    c = new Map();
    store.set(name, c);
  }
  return c;
}

function makeDocRef(colName: string, id: string) {
  return {
    id,
    get: async () => {
      const data = getCol(colName).get(id);
      return {
        exists: Boolean(data),
        id,
        data: () => (data ? structuredClone(data) : undefined),
      };
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => ({
    collection: (colName: string) => ({
      doc: (id: string) => makeDocRef(colName, id),
      where: (field: string, _op: string, value: unknown) => ({
        limit: () => ({
          get: async () => {
            const docs = Array.from(getCol(colName).entries())
              .filter(([, d]) => d[field] === value)
              .map(([id, data]) => ({
                id,
                data: () => structuredClone(data),
              }));
            return { empty: docs.length === 0, docs };
          },
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/firebase/firestore", () => ({
  institutesCollection: () => ({
    doc: (id: string) => makeDocRef("institutes", id),
  }),
  studentsCollection: () => ({
    doc: (id: string) => makeDocRef("students", id),
  }),
}));

import {
  resolvePublicVerificationById,
  verifyCertificatePublic,
  verifyMarksheetPublic,
} from "@/services/verification.service";
import { generateVerificationId } from "@/lib/utils/ids";

describe("Public Marksheet & Certificate Verification System", () => {
  beforeEach(() => {
    store.clear();
    getCol("institutes").set("inst_1", {
      id: "inst_1",
      name: "SBCI Computer Institute",
      logoUrl: "https://example.com/logo.png",
    });
    getCol("students").set("stu_1", {
      id: "stu_1",
      fullName: "Aarav Sharma",
      studentCode: "SBC1001",
      email: "private@student.test",
      phone: "9999999999",
      address: "Private Address",
      sessionFromDate: "2026-01-01",
      sessionToDate: "2026-12-31",
      photoUrl: "https://example.com/photo.jpg",
    });
    getCol("certificates").set("cert_1", {
      id: "cert_1",
      certificateNumber: "CERT-2026-001",
      verificationId: "VER_AABBCCDD11223344",
      instituteId: "inst_1",
      instituteName: "SBCI Computer Institute",
      studentId: "stu_1",
      studentCode: "SBC1001",
      studentName: "Aarav Sharma",
      courseName: "ADCA",
      grade: "A+",
      status: "issued",
      issuedAt: "2026-12-15T10:00:00.000Z",
    });
    getCol("marksheets").set("ms_1", {
      id: "ms_1",
      verificationId: "MSV_9988776655443322",
      instituteId: "inst_1",
      examId: "DIRECT_1",
      examTitle: "ADCA Final Exam",
      studentId: "stu_1",
      studentCode: "SBC1001",
      studentName: "Aarav Sharma",
      batchName: "10:00 AM",
      marks: [{ subjectName: "MS Word", maxMarks: 100, obtainedMarks: 88 }],
      totalMax: 100,
      totalObtained: 88,
      percentage: 88,
      grade: "A+",
      result: "PASS",
      published: true,
      createdAt: "2026-12-15T10:00:00.000Z",
    });
  });

  it("generates non-predictable verification IDs with distinct prefixes", () => {
    const cId = generateVerificationId("VER");
    const mId = generateVerificationId("MSV");
    expect(cId).toMatch(/^VER_[A-F0-9]{16}$/);
    expect(mId).toMatch(/^MSV_[A-F0-9]{16}$/);
  });

  it("verifies valid certificate and blocks cross-type lookup", async () => {
    const cert = await verifyCertificatePublic("ver_aabbccdd11223344");
    expect(cert?.documentType).toBe("certificate");
    expect(cert?.instituteName).toBe("SBCI Computer Institute");
    expect(cert?.studentPhotoUrl).toBe("https://example.com/photo.jpg");
    // Must not expose private PII
    expect(JSON.stringify(cert)).not.toContain("private@student.test");
    expect(JSON.stringify(cert)).not.toContain("9999999999");

    // Marksheet ID must NOT match certificate endpoint
    expect(await verifyCertificatePublic("MSV_9988776655443322")).toBeNull();
  });

  it("verifies valid marksheet by verificationId and legacy doc id, and blocks cross-type lookup", async () => {
    const ms = await verifyMarksheetPublic("MSV_9988776655443322");
    expect(ms?.documentType).toBe("marksheet");
    expect(ms?.totalObtained).toBe(88);
    expect(ms?.marks).toHaveLength(1);
    expect(ms?.status).toBe("issued");

    // Backward compatibility for legacy marksheet doc ID
    const legacyMs = await verifyMarksheetPublic("ms_1");
    expect(legacyMs?.marksheetId).toBe("ms_1");

    // Certificate ID must NOT match marksheet endpoint
    expect(await verifyMarksheetPublic("VER_AABBCCDD11223344")).toBeNull();
  });

  it("handles revoked certificates/marksheets and invalid IDs accurately", async () => {
    getCol("certificates").set("cert_rev", {
      id: "cert_rev",
      certificateNumber: "CERT-REV",
      verificationId: "VER_REVOKED123",
      instituteId: "inst_1",
      instituteName: "SBCI",
      studentId: "stu_1",
      studentCode: "SBC1001",
      studentName: "Aarav Sharma",
      courseName: "ADCA",
      grade: "A",
      status: "revoked",
      revokeReason: "Issued in error",
      issuedAt: "2026-12-15T10:00:00.000Z",
    });

    const rev = await resolvePublicVerificationById("VER_REVOKED123");
    expect(rev?.status).toBe("revoked");
    expect(rev?.revokeReason).toBe("Issued in error");

    expect(await resolvePublicVerificationById("INVALID_999")).toBeNull();
  });
});
