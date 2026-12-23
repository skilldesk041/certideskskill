import { Firestore } from "@google-cloud/firestore";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "@/app/api/institute/students/[id]/route";
import { computeMonthlyDueBreakdown } from "@/lib/finance/monthly-dues";
import { listInstituteFees } from "@/services/fee.service";
import { collectInstituteFee } from "@/services/institute-finance.service";
import { getStudentFeeStartMonthForEdit } from "@/services/student.service";
import type { SessionUser } from "@/types/auth";

vi.mock("server-only", () => ({}));
const { actor, institute, emulator } = vi.hoisted(() => {
  const institute = {
    id: crypto.randomUUID(),
    code: "TEST",
    name: "Test Institute",
    status: "active",
    pricing: { profileUpdateFeePaise: 0 },
  };
  return {
    institute,
    actor: {
      uid: "admin",
      email: null,
      role: "institute_admin",
      instituteId: institute.id,
      studentId: null,
      permissions: [],
      mustChangePassword: false,
    } satisfies SessionUser,
    emulator: /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? ""),
  };
});
const db = emulator ? new Firestore({ projectId: "demo-fee-start" }) : undefined;
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: () => db }));
vi.mock("@/lib/security/tenant", () => ({
  resolveAuthorizedInstitute: async () => institute,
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

afterAll(async () => db?.terminate());

describe.skipIf(!emulator)("fee start month with Firestore emulator", () => {
  const createdAt = "2026-01-01";
  const profile = {
    fullName: "Test Student",
    phone: "1234567890",
    courseName: "Course",
    batchName: "Batch",
  };

  async function seedStudent() {
    const id = crypto.randomUUID();
    await db!.collection("institutes").doc(institute.id).set(institute);
    await db!
      .collection("students")
      .doc(id)
      .set({
        ...profile,
        id,
        instituteId: institute.id,
        studentCode: id,
        sessionFromDate: createdAt,
        createdAt,
      });
    const url = `http://localhost/api/institute/students/${id}`;
    const context = { params: Promise.resolve({ id }) };
    const patch = (fields: object) =>
      PATCH(
        new NextRequest(url, {
          method: "PATCH",
          body: JSON.stringify({ ...profile, ...fields }),
        }),
        context
      );
    const read = async () => {
      const response = await GET(new NextRequest(url), context);
      expect(response.status).toBe(200);
      return (await response.json()).data.student;
    };
    return { id, patch, read };
  }

  it("loads legacy months, confirms conflicts, preserves payment history and reads back the updated schedule", async () => {
    const { id, patch, read } = await seedStudent();
    const planId = `FPL_${id}`;
    await db!.collection("student_fee_plans").doc(planId).set({
      id: planId,
      instituteId: institute.id,
      studentId: id,
      studentCode: id,
      studentName: profile.fullName,
      courseName: profile.courseName,
      createdAt,
      updatedAt: createdAt,
      startDate: "2026-02-01",
      monthlyFeePaise: 10_000,
      durationMonths: 3,
      totalFeePaise: 30_000,
      paidPaise: 0,
      pendingPaise: 30_000,
      discountPaise: 0,
    });
    expect(await getStudentFeeStartMonthForEdit(await read())).toBe("2026-02");
    const paymentResult = await collectInstituteFee(actor, {
      feePlanId: planId,
      amountRupees: 150,
      method: "cash",
      feePeriod: "February 2026, March 2026",
    });
    const history = async () =>
      Promise.all(
        ["fee_payments", "feeReceipts"].map(async (collection) => {
          const snap = await db!
            .collection(collection)
            .where("studentId", "==", id)
            .get();
          return snap.docs.map((doc) => [doc.id, doc.data()]);
        })
      );
    const before = await history();
    expect(before).toEqual([
      [[paymentResult.payment.id, paymentResult.payment]],
      [[paymentResult.receipt.id, paymentResult.receipt]],
    ]);
    const unconfirmed = await patch({ feeStartMonth: "2026-05" });
    expect(unconfirmed.status).toBe(409);
    expect((await unconfirmed.json()).error.code).toBe(
      "FEE_START_MONTH_CONFIRMATION_REQUIRED"
    );
    expect((await read()).feeStartMonth).toBeUndefined();
    expect(
      (await patch({ feeStartMonth: "2026-05", confirmFeeStartMonthChange: true })).status
    ).toBe(200);
    expect(await getStudentFeeStartMonthForEdit(await read())).toBe("2026-05");
    expect((await read()).sessionFromDate).toBe(createdAt);
    const result = await listInstituteFees(actor);
    const plan = result.plans.find((entry) => entry.id === planId)!;
    expect(plan).toMatchObject({
      feeStartMonth: "2026-05",
      paidPaise: 15_000,
      pendingPaise: 15_000,
    });
    const breakdown = computeMonthlyDueBreakdown(plan, new Date(2026, 4, 15));
    expect(breakdown.installments.map((item) => [item.monthKey, item.paidPaise])).toEqual(
      [
        ["2026-02", 10_000],
        ["2026-03", 5_000],
        ["2026-05", 0],
      ]
    );
    expect(breakdown).toMatchObject({ overduePaise: 5_000, dueThisMonthPaise: 10_000 });
    await expect(
      collectInstituteFee(actor, {
        feePlanId: planId,
        amountRupees: 50,
        method: "cash",
        expectedFeeStartMonth: "2026-02",
      })
    ).rejects.toMatchObject({ code: "FEE_SCHEDULE_CHANGED" });
    expect(await history()).toEqual(before);
  }, 60_000);

  it("keeps the month independent of the session date and applies it to a new collection plan", async () => {
    const { id, patch, read } = await seedStudent();
    expect((await patch({ feeStartMonth: "2026-13" })).status).toBe(400);
    expect((await patch({ feeStartMonth: "2026-07" })).status).toBe(200);
    expect((await patch({ sessionFromDate: "2026-03-01" })).status).toBe(200);
    expect(await read()).toMatchObject({
      feeStartMonth: "2026-07",
      sessionFromDate: "2026-03-01",
    });
    const { plan } = await collectInstituteFee(actor, {
      studentId: id,
      amountRupees: 50,
      totalFeeRupees: 200,
      method: "cash",
      expectedFeeStartMonth: "2026-07",
    });
    expect(plan).toMatchObject({
      feeStartMonth: "2026-07",
      startDate: "2026-07-01",
      pendingPaise: 15_000,
    });
  }, 60_000);
});
