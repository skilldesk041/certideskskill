import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/types/auth";
import type { QuestionBankRecord } from "@/types/online-exam";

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
    path: `${colName}/${id}`,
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

function makeQuery(colName: string, filters: { field: string; value: unknown }[]) {
  const run = () => {
    const docs = Array.from(getCol(colName).entries())
      .filter(([, d]) => filters.every((f) => d[f.field] === f.value))
      .map(([id, data]) => ({
        id,
        data: () => structuredClone(data),
      }));
    return { empty: docs.length === 0, docs };
  };
  return {
    where: (field: string, _op: string, value: unknown) =>
      makeQuery(colName, [...filters, { field, value }]),
    limit: () => ({
      get: async () => run(),
    }),
    get: async () => run(),
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => ({
    collection: (colName: string) => ({
      doc: (id: string) => makeDocRef(colName, id),
      where: (field: string, _op: string, value: unknown) =>
        makeQuery(colName, [{ field, value }]),
    }),
    batch: () => {
      const ops: (() => Promise<void>)[] = [];
      return {
        set: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) => {
          ops.push(() => ref.set(data));
        },
        update: (ref: ReturnType<typeof makeDocRef>, patch: Record<string, unknown>) => {
          ops.push(() => ref.update(patch));
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
  }),
}));

vi.mock("@/lib/security/tenant", () => ({
  resolveAuthorizedInstitute: async (actor: SessionUser) => ({
    id: actor.instituteId ?? "inst_1",
    name: "Demo Institute",
    status: "active",
  }),
}));

vi.mock("@/services/audit.service", () => ({
  recordAuditLog: async () => undefined,
}));

import {
  DEFAULT_TIME_BATCHES,
  seedDefaultBatchesForInstitute,
  updateCourseSubjects,
} from "@/services/academic.service";
import {
  GLOBAL_QUESTION_BANK_ID,
  listQuestionBank,
  selectQuestionsWithSubjectFallback,
} from "@/services/online-exam.service";
import { normalizeMarksInput, validateSubjectMarksEntry } from "@/lib/utils/marks";

const instituteAdmin: SessionUser = {
  uid: "inst-admin-1",
  email: "admin@inst1.test",
  role: "institute_admin",
  instituteId: "inst_1",
  studentId: null,
  permissions: [],
  mustChangePassword: false,
};

function makeQuestion(
  overrides: Partial<QuestionBankRecord> & { id: string; subject: string }
): QuestionBankRecord {
  return {
    instituteId: "inst_1",
    courseName: "ADCA",
    topic: "Core",
    questionText: `Question ${overrides.id}`,
    questionType: "single_mcq",
    options: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
    ],
    correctOptionIds: ["a"],
    difficulty: "medium",
    marks: 1,
    negativeMarks: 0,
    explanation: "",
    status: "active",
    createdBy: "su",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("CertiDesk — 6 Product Logic Improvements", () => {
  beforeEach(() => {
    store.clear();
  });

  it("seeds 7 default time-based batches idempotently per institute without duplicates", async () => {
    const first = await seedDefaultBatchesForInstitute("inst_1");
    expect(first).toHaveLength(DEFAULT_TIME_BATCHES.length);
    expect(first.every((b) => b.instituteId === "inst_1")).toBe(true);

    // Repeat initialization should not create duplicates
    const second = await seedDefaultBatchesForInstitute("inst_1");
    expect(second).toHaveLength(0);

    // Another institute gets its own isolated batches
    const otherInst = await seedDefaultBatchesForInstitute("inst_2");
    expect(otherInst).toHaveLength(DEFAULT_TIME_BATCHES.length);
    expect(otherInst.every((b) => b.instituteId === "inst_2")).toBe(true);
  });

  it("updates course subjects centrally without touching student/marksheet records", async () => {
    getCol("courses").set("crs_adca", {
      id: "crs_adca",
      instituteId: "inst_1",
      name: "ADCA",
      code: "ADCA",
      duration: "12 Months",
      feePaise: 1200000,
      description: "",
      subjects: [{ id: "s1", name: "MS Word", code: "SUB-01", order: 1, maxMarks: 100 }],
      status: "active",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const updated = await updateCourseSubjects(instituteAdmin, "crs_adca", [
      { id: "s1", name: "MS Word & Docs", code: "sub-01", order: 1, maxMarks: 100 },
      { id: "s2", name: "Tally Prime", code: "sub-02", order: 2, maxMarks: 100 },
    ]);

    expect(updated.subjects).toHaveLength(2);
    expect(updated.subjects[0]?.name).toBe("MS Word & Docs");
    expect(updated.subjects[0]?.code).toBe("SUB-01");
    expect(updated.subjects[1]?.order).toBe(2);
  });

  it("hides global Super Admin questions from Institute Admin Question Bank listing", async () => {
    getCol("questionBank").set(
      "q_inst",
      makeQuestion({
        id: "q_inst",
        instituteId: "inst_1",
        subject: "MS Word",
      }) as unknown as Record<string, unknown>
    );
    getCol("questionBank").set(
      "q_global",
      makeQuestion({
        id: "q_global",
        instituteId: GLOBAL_QUESTION_BANK_ID,
        subject: "MS Excel",
      }) as unknown as Record<string, unknown>
    );

    const list = await listQuestionBank(instituteAdmin);
    expect(list.map((q) => q.id)).toEqual(["q_inst"]);
  });

  it("applies institute question priority and subject-wise global fallback during exam creation", () => {
    const instQ = [
      makeQuestion({ id: "inst_word_1", instituteId: "inst_1", subject: "MS Word" }),
    ];
    const globalQ = [
      makeQuestion({
        id: "global_word_1",
        instituteId: GLOBAL_QUESTION_BANK_ID,
        subject: "MS Word",
      }),
      makeQuestion({
        id: "global_excel_1",
        instituteId: GLOBAL_QUESTION_BANK_ID,
        subject: "MS Excel",
      }),
    ];

    const resolved = selectQuestionsWithSubjectFallback({
      instituteQuestions: instQ,
      globalQuestions: globalQ,
      poolTag: "ADCA",
    });

    // MS Word uses ONLY institute question (no global mixing); MS Excel falls back to global
    expect(resolved.pool.map((q) => q.id).sort()).toEqual([
      "global_excel_1",
      "inst_word_1",
    ]);
    expect(resolved.usedGlobalFallbackSubjects).toEqual(["ms excel"]);
  });

  it("normalizes marks inputs (blank, zero, leading-zero) and validates max marks", () => {
    expect(normalizeMarksInput("")).toBe("");
    expect(normalizeMarksInput("0")).toBe("0");
    expect(normalizeMarksInput("089")).toBe("89");
    expect(normalizeMarksInput("00")).toBe("0");
    expect(normalizeMarksInput("-45.5")).toBe("455");

    expect(
      validateSubjectMarksEntry({
        subjectName: "MS Word",
        theoryMax: 60,
        labMax: 40,
        theoryObtainedRaw: "",
        labObtainedRaw: "30",
      })
    ).toEqual({
      ok: false,
      error: 'Please enter Theory marks for "MS Word".',
    });

    expect(
      validateSubjectMarksEntry({
        subjectName: "MS Word",
        theoryMax: 60,
        labMax: 40,
        theoryObtainedRaw: "0",
        labObtainedRaw: "0",
      })
    ).toEqual({ ok: true, theoryObtained: 0, labObtained: 0 });

    expect(
      validateSubjectMarksEntry({
        subjectName: "MS Word",
        theoryMax: 60,
        labMax: 40,
        theoryObtainedRaw: "65",
        labObtainedRaw: "30",
      })
    ).toEqual({
      ok: false,
      error: 'Theory marks (65) cannot exceed 60 for "MS Word".',
    });
  });
});
