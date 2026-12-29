import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  tenant: vi.fn(),
  institute: vi.fn(),
  student: vi.fn(),
  platform: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/session", () => ({
  requireSessionUser: mocks.actor,
  AuthError: class extends Error {},
}));
vi.mock("@/lib/security/tenant", () => ({ resolveAuthorizedInstitute: mocks.tenant }));
vi.mock("@/services/institute-dashboard.service", () => ({
  getInstituteDashboardData: mocks.institute,
}));
vi.mock("@/services/student-portal.service", () => ({
  getStudentDashboardData: mocks.student,
}));
vi.mock("@/services/su-dashboard.service", () => ({
  getSuperAdminDashboardData: mocks.platform,
}));
vi.mock("@/lib/utils/api-response", () => ({
  jsonOk: (data: unknown) => Response.json({ ok: true, data }),
  jsonError: (status: number, code: string) => Response.json({ code }, { status }),
  handleApiError: () => Response.json({}, { status: 401 }),
}));

import { GET } from "@/app/api/mobile/v1/overview/route";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.tenant.mockResolvedValue({ id: "tenant-a", code: "A", name: "Institute A" });
});

it("requires server authentication before querying dashboard data", async () => {
  mocks.actor.mockRejectedValue(new Error("Unauthorized"));
  expect((await GET()).status).toBe(401);
  expect(mocks.institute).not.toHaveBeenCalled();
  expect(mocks.student).not.toHaveBeenCalled();
  expect(mocks.platform).not.toHaveBeenCalled();
});

it("blocks dashboard data until the required password is changed", async () => {
  mocks.actor.mockResolvedValue({ role: "student", mustChangePassword: true });
  expect((await GET()).status).toBe(403);
  expect(mocks.student).not.toHaveBeenCalled();
});

it("returns only metrics permitted by the staff account and uses the server-resolved institute", async () => {
  mocks.actor.mockResolvedValue({ role: "staff", permissions: ["students:read"] });
  mocks.institute.mockResolvedValue({
    metrics: {
      totalStudents: 12,
      activeStudents: 10,
      pendingFeesPaise: 30000,
    },
  });
  const response = await GET();
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(mocks.institute).toHaveBeenCalledWith("tenant-a", "month");
  const json = await response.json();
  expect(json.data.metrics).toEqual([
    { label: "Students", value: "12" },
    { label: "Active students", value: "10" },
  ]);
  expect(mocks.platform).not.toHaveBeenCalled();
});

it("uses student-specific data rather than an institute-wide or platform query", async () => {
  const actor = { role: "student", studentId: "student-a" };
  mocks.actor.mockResolvedValue(actor);
  mocks.student.mockResolvedValue({
    student: { fullName: "Test Student", courseName: "DCA" },
    institute: { name: "Institute A" },
    attendanceTotalDays: 0,
    upcomingExams: [],
    certificateCount: 0,
    feeSummary: { pendingFeePaise: 0 },
  });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(mocks.student).toHaveBeenCalledWith(actor);
  expect(mocks.institute).not.toHaveBeenCalled();
});
