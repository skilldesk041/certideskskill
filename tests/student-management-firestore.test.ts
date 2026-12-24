import { Firestore } from "@google-cloud/firestore";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { GET as batchGet } from "@/app/api/institute/batches/[batchId]/route";
import { POST as lifecyclePost } from "@/app/api/institute/students/[id]/lifecycle/route";
import { PATCH as changeStatus } from "@/app/api/institute/students/[id]/status/route";
import { POST as admit } from "@/app/api/institute/students/route";
import { computeMonthlyDueBreakdown } from "@/lib/finance/monthly-dues";
import { listCompletedStudents } from "@/services/completed-students.service";
import { collectInstituteFee } from "@/services/institute-finance.service";
import { checkStudentCertificateEligibilitySummary } from "@/services/student-lifecycle.service";
import { listInstituteStudentsPaginated } from "@/services/student.service";
import type { SessionUser } from "@/types/auth";
import type { StudentFeePlanRecord } from "@/types/academic";

vi.mock("server-only", () => ({}));
const { actor, institute, emulator } = vi.hoisted(() => {
  const institute = {
    id: crypto.randomUUID(),
    code: "TEST",
    name: "Test Institute",
    status: "active",
    walletBalancePaise: 1_000_000,
    pricing: { admissionFeePaise: 100, profileUpdateFeePaise: 0, certificateFeePaise: 0 },
  };
  return {
    institute,
    actor: {
      uid: "admin",
      role: "institute_admin",
      email: "admin@example.test",
      instituteId: institute.id,
      studentId: null,
      mustChangePassword: false,
      permissions: [],
    } satisfies SessionUser,
    emulator: /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? ""),
  };
});
const db = emulator ? new Firestore({ projectId: "demo-student-management" }) : undefined;
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => db,
  getAdminAuth: () => ({
    createUser: async () => ({ uid: crypto.randomUUID() }),
    getUserByEmail: async () => {
      throw Object.assign(new Error("Missing"), { code: "auth/user-not-found" });
    },
    setCustomUserClaims: async () => undefined,
    updateUser: async () => undefined,
    revokeRefreshTokens: async () => undefined,
    deleteUser: async () => undefined,
  }),
}));
vi.mock("@/lib/security/tenant", () => ({
  resolveAuthorizedInstitute: async () => institute,
}));
vi.mock("@/services/emergency-policy.service", () => ({
  assertServiceAllowed: async () => undefined,
}));
vi.mock("@/services/popup-messages.service", () => ({
  sendInstitutePopupMessage: async () => undefined,
}));
vi.mock("@/services/student-activation.service", () => ({
  createStudentActivationToken: async () => null,
}));
vi.mock("@/lib/security/session", () => ({
  requireSessionUser: async () => actor,
  AuthError: class extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));

afterAll(async () => {
  await db?.terminate();
});

describe.skipIf(!emulator)("student management against Firestore", () => {
  const user = actor;
  const createdAt = "2025-01-01";

  async function seedBatch(capacity: number) {
    const batch = {
      id: crypto.randomUUID(),
      instituteId: institute.id,
      name: "Morning",
      courseId: "course",
      courseName: "Office Skills",
      teacherName: "Test Teacher",
      timing: "9 AM",
      capacity,
      status: "active",
      enrolledCount: 0,
    };
    await db!.collection("batches").doc(batch.id).set(batch);
    return batch;
  }

  async function seedStudent(batchId: string, extra: Record<string, unknown> = {}) {
    const id = crypto.randomUUID();
    const student = {
      id,
      uid: id,
      studentCode: id,
      instituteId: institute.id,
      fullName: "Test Student",
      createdAt,
      updatedAt: createdAt,
      sessionToDate: "2025-07-01",
      admissionDate: createdAt,
      courseName: "Office Skills",
      status: "active",
      batchId,
      batchName: "Morning",
      ...extra,
    };
    const write = db!.batch();
    write.set(db!.collection("students").doc(id), student);
    write.set(db!.collection("users").doc(id), { disabled: false });
    write.set(db!.collection("login_mappings").doc(`student_${id}`), { active: true });
    await write.commit();
    return id;
  }

  function studentRequest(id: string, section: string, method: string, body: unknown) {
    return new NextRequest(`http://localhost/api/institute/students/${id}/${section}`, {
      method,
      body: JSON.stringify(body),
    });
  }

  it("reads only a tenant's selected batch roster, tracks occupancy and rejects reopening into a full batch", async () => {
    const batch = await seedBatch(1);
    const otherBatch = await seedBatch(2);
    const id = await seedStudent(batch.id);
    await seedStudent(otherBatch.id);
    await seedStudent(batch.id, { instituteId: "foreign-tenant" });
    const roster = async (batchId: string) =>
      batchGet(
        new NextRequest(`http://localhost/api/institute/batches/${batchId}?roster=1`),
        { params: Promise.resolve({ batchId }) }
      );
    expect((await (await roster(batch.id)).json()).data).toMatchObject({
      batch: { teacherName: "Test Teacher", capacity: 1, enrolledCount: 1 },
      students: [{ id, sessionToDate: "2025-07-01" }],
    });
    expect(
      (await listCompletedStudents(user, "duration-ended")).some((item) => item.id === id)
    ).toBe(true);
    const status = (value: string, fields = {}) =>
      changeStatus(studentRequest(id, "status", "PATCH", { status: value, ...fields }), {
        params: Promise.resolve({ id }),
      });
    expect(
      (await status("on_leave", { seatRetained: false, reason: "Temporary leave" }))
        .status
    ).toBe(200);
    expect(
      (await db!.collection("batches").doc(batch.id).get()).data()?.enrolledCount
    ).toBe(0);
    expect((await status("completed", { completionDate: "2025-08-01" })).status).toBe(
      200
    );
    expect(
      (await listCompletedStudents(user, "completed")).find((item) => item.id === id)
    ).toMatchObject({
      completionDate: "2025-08-01",
      pendingPaise: 0,
      certificateIssued: false,
    });
    expect(
      (await listInstituteStudentsPaginated(user, { excludeCompleted: true })).items.some(
        (item) => item.id === id
      )
    ).toBe(false);
    await seedStudent(batch.id);
    const denied = await status("active");
    expect(denied.status).toBe(409);
    expect((await denied.json()).error.code).toBe("BATCH_FULL");
    expect((await db!.collection("students").doc(id).get()).data()?.status).toBe(
      "completed"
    );
  }, 60_000);

  it("admits a Certificate Only student with one charge and no batch", async () => {
    await db!.collection("institutes").doc(institute.id).set(institute);
    const response = await admit(
      new NextRequest("http://localhost/api/institute/students", {
        method: "POST",
        body: JSON.stringify({
          fullName: "Certificate Example",
          email: `${crypto.randomUUID()}@example.test`,
          phone: "1234567890",
          courseName: "Office Skills",
          studentType: "certificate_only",
          certificateFeePaise: 5500,
          admissionDate: createdAt,
        }),
      })
    );
    const result = await response.json();
    expect(result).toMatchObject({
      ok: true,
      data: { student: { studentType: "certificate_only", batchId: null } },
    });
    const id = result.data.student.id;
    const plan = (
      await db!.collection("student_fee_plans").doc(`FPL_${id}`).get()
    ).data() as StudentFeePlanRecord;
    expect(computeMonthlyDueBreakdown(plan).installments).toMatchObject([
      { label: "Certificate Fee", amountPaise: 5500 },
    ]);
    expect(await checkStudentCertificateEligibilitySummary(user, id)).toMatchObject({
      eligible: false,
    });
  }, 60_000);

  it("requires a fresh conversion preview and preserves existing payment and receipt records", async () => {
    const batch = await seedBatch(3);
    const id = await seedStudent(batch.id);
    const planId = `FPL_${id}`;
    await db!.collection("student_fee_plans").doc(planId).set({
      id: planId,
      instituteId: institute.id,
      studentId: id,
      studentCode: id,
      studentName: "Test Student",
      courseName: "Office Skills",
      createdAt,
      updatedAt: createdAt,
      startDate: createdAt,
      monthlyFeePaise: 10_000,
      durationMonths: 3,
      totalFeePaise: 30_000,
      paidPaise: 0,
      pendingPaise: 30_000,
      discountPaise: 0,
    });
    const payment = await collectInstituteFee(user, {
      feePlanId: planId,
      amountRupees: 150,
      method: "cash",
      feePeriod: "January 2025, February 2025",
    });
    const convert = (fields: object) =>
      lifecyclePost(
        studentRequest(id, "lifecycle", "POST", {
          action: "change_type",
          studentType: "certificate_only",
          certificateFeePaise: 8000,
          ...fields,
        }),
        { params: Promise.resolve({ id }) }
      );
    expect((await convert({})).status).toBe(409);
    const { data } = await (await convert({ preview: true })).json();
    expect(data.preview).toMatchObject({
      currentPendingPaise: 15_000,
      preservedPaidPaise: 15_000,
      newPendingPaise: 8000,
    });
    expect((await convert({ confirmationVersion: data.preview.version })).status).toBe(
      200
    );
    const plan = (
      await db!.collection("student_fee_plans").doc(planId).get()
    ).data() as StudentFeePlanRecord;
    expect(computeMonthlyDueBreakdown(plan).installments).toMatchObject([
      { label: "January 2025", paidPaise: 10_000 },
      { label: "February 2025", paidPaise: 5000 },
      { label: "Certificate Fee", pendingPaise: 8000 },
    ]);
    expect(
      (await db!.collection("fee_payments").doc(payment.payment.id).get()).data()
    ).toEqual(payment.payment);
    expect(
      (await db!.collection("feeReceipts").doc(payment.receipt.id).get()).data()
    ).toEqual(payment.receipt);
    expect((await db!.collection("students").doc(id).get()).data()).toMatchObject({
      batchId: null,
      studentType: "certificate_only",
    });
    await collectInstituteFee(user, {
      feePlanId: planId,
      amountRupees: 80,
      method: "cash",
      feePeriod: "Certificate Fee",
    });
    expect(
      (
        await changeStatus(
          studentRequest(id, "status", "PATCH", { status: "completed" }),
          { params: Promise.resolve({ id }) }
        )
      ).status
    ).toBe(200);
    expect(await checkStudentCertificateEligibilitySummary(user, id)).toMatchObject({
      eligible: true,
    });
    expect(
      (await listCompletedStudents(user, "certificate-only")).some(
        (item) => item.id === id
      )
    ).toBe(true);
  }, 60_000);
});
