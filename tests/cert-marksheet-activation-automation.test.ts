import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeCourseCountdown,
  computeCourseEndDate,
  parseCourseDurationMonths,
} from "@/lib/utils/course-countdown";
import { allocateMarksByTargetPercentage } from "@/lib/utils/marks";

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
    set: async (data: Record<string, unknown>) => {
      getCol(colName).set(id, structuredClone(data));
    },
    update: async (patch: Record<string, unknown>) => {
      const prev = getCol(colName).get(id) ?? {};
      getCol(colName).set(id, { ...prev, ...structuredClone(patch) });
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => ({
    collection: (colName: string) => ({
      doc: (id: string) => makeDocRef(colName, id),
    }),
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: ReturnType<typeof makeDocRef>) => Promise<unknown>;
        update: (
          ref: ReturnType<typeof makeDocRef>,
          patch: Record<string, unknown>
        ) => void;
      }) => Promise<T>
    ) => {
      const ops: (() => Promise<void>)[] = [];
      const tx = {
        get: (ref: ReturnType<typeof makeDocRef>) => ref.get(),
        update: (ref: ReturnType<typeof makeDocRef>, patch: Record<string, unknown>) => {
          ops.push(() => ref.update(patch));
        },
      };
      const res = await fn(tx);
      for (const op of ops) await op();
      return res;
    },
  }),
  getAdminAuth: () => ({
    getUser: async (uid: string) => ({
      uid,
      email: "stu@student.certidesk.internal",
      customClaims: { role: "student", mustChangePassword: true },
    }),
    updateUser: async () => undefined,
    setCustomUserClaims: async () => undefined,
  }),
}));

vi.mock("@/lib/firebase/firestore", () => ({
  usersCollection: () => ({ doc: (id: string) => makeDocRef("users", id) }),
  studentsCollection: () => ({ doc: (id: string) => makeDocRef("students", id) }),
}));

vi.mock("@/services/audit.service", () => ({
  recordAuditLog: async () => undefined,
}));

import {
  completeStudentActivation,
  createStudentActivationToken,
  hashActivationToken,
  inspectStudentActivationToken,
} from "@/services/student-activation.service";

describe("Certificate Countdown, Target % Auto-Marks, End-Date & Activation Token", () => {
  beforeEach(() => {
    store.clear();
  });

  it("calculates course end date accurately and rejects invalid durations", () => {
    expect(parseCourseDurationMonths(undefined, "12 Months")).toBe(12);
    expect(parseCourseDurationMonths(undefined, "1 Year")).toBe(12);
    expect(parseCourseDurationMonths(6, "6 Months")).toBe(6);
    expect(parseCourseDurationMonths(undefined, "Invalid")).toBeNull();

    expect(computeCourseEndDate("2026-09-01", 12)).toBe("2027-08-31");
    expect(computeCourseEndDate("2026-01-01", 6)).toBe("2026-06-30");
    expect(computeCourseEndDate("bad-date", 12)).toBeNull();
  });

  it("computes real-time countdown and clamps expired dates to zero (never negative)", () => {
    const future = computeCourseCountdown(
      { sessionFromDate: "2026-01-01", sessionToDate: "2026-12-31" },
      Date.parse("2026-12-30T23:59:59.000Z")
    );
    expect(future.isCompleted).toBe(false);
    expect(future.days).toBe(1);
    expect(future.remainingMs).toBeGreaterThan(0);

    const expired = computeCourseCountdown(
      { sessionFromDate: "2025-01-01", sessionToDate: "2025-12-31" },
      Date.parse("2026-12-16T00:00:00.000Z")
    );
    expect(expired.isCompleted).toBe(true);
    expect(expired.remainingMs).toBe(0);
    expect(expired.days).toBe(0);
    expect(expired.hours).toBe(0);
    expect(expired.minutes).toBe(0);
    expect(expired.seconds).toBe(0);
  });

  it("allocates marks by target percentage within +-1% and respects subject max limits", () => {
    const subjects = [
      { subjectName: "Computer Fundamentals", theoryMax: 70, labMax: 30 },
      { subjectName: "MS Office", theoryMax: 40, labMax: 60 },
      { subjectName: "Tally Prime", theoryMax: 60, labMax: 40 },
    ];
    const res = allocateMarksByTargetPercentage(subjects, 91);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(Math.abs(res.actualPercentage - 91)).toBeLessThanOrEqual(1);
      for (let i = 0; i < subjects.length; i++) {
        const row = res.rows[i]!;
        expect(Number(row.theoryObtained)).toBeLessThanOrEqual(subjects[i]!.theoryMax);
        expect(Number(row.labObtained)).toBeLessThanOrEqual(subjects[i]!.labMax);
      }
    }

    expect(allocateMarksByTargetPercentage(subjects, 105).ok).toBe(false);
  });

  it("creates hashed single-use student activation tokens and invalidates them after use or expiry", async () => {
    const { rawToken } = await createStudentActivationToken({
      studentId: "stu_1",
      instituteId: "inst_1",
      authUid: "uid_1",
      studentCode: "INS1001",
      studentName: "Aarav",
      expiryHours: 24,
    });

    const hash = hashActivationToken(rawToken);
    expect(getCol("student_activation_tokens").has(hash)).toBe(true);
    expect(getCol("student_activation_tokens").get(hash)?.rawToken).toBeUndefined();

    const inspected = await inspectStudentActivationToken(rawToken);
    expect(inspected.studentCode).toBe("INS1001");

    const completed = await completeStudentActivation({
      rawToken,
      newPassword: "StrongPassword123",
    });
    expect(completed.studentId).toBe("stu_1");

    // Reusing the same token must fail
    await expect(inspectStudentActivationToken(rawToken)).rejects.toThrow(
      /already been used/
    );

    // Expired token must fail
    const { rawToken: expToken } = await createStudentActivationToken({
      studentId: "stu_2",
      instituteId: "inst_1",
      authUid: "uid_2",
      studentCode: "INS1002",
      studentName: "Riya",
      expiryHours: 1,
    });
    const expHash = hashActivationToken(expToken);
    getCol("student_activation_tokens").set(expHash, {
      ...getCol("student_activation_tokens").get(expHash),
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    await expect(inspectStudentActivationToken(expToken)).rejects.toThrow(/expired/);
  });
});
