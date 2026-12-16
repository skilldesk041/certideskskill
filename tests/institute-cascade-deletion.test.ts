import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/types/auth";

const store = new Map<string, Map<string, Record<string, unknown>>>();
const deletedAuthUids: string[] = [];
const revokedAuthUids: string[] = [];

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
    delete: async () => {
      getCol(colName).delete(id);
    },
  };
}

function makeQuery(colName: string, filters: { field: string; value: unknown }[]) {
  const run = () => {
    const docs = Array.from(getCol(colName).entries())
      .filter(([, d]) => filters.every((f) => d[f.field] === f.value))
      .map(([id, data]) => ({
        id,
        ref: makeDocRef(colName, id),
        data: () => structuredClone(data),
      }));
    return { empty: docs.length === 0, size: docs.length, docs };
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
        delete: (ref: ReturnType<typeof makeDocRef>) => {
          ops.push(() => ref.delete());
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
    recursiveDelete: async (ref: { path: string }) => {
      const [col, id] = ref.path.split("/");
      if (col && id) getCol(col).delete(id);
    },
  }),
  getAdminAuth: () => ({
    deleteUser: async (uid: string) => {
      deletedAuthUids.push(uid);
    },
    revokeRefreshTokens: async (uid: string) => {
      revokedAuthUids.push(uid);
    },
  }),
}));

vi.mock("@/services/audit.service", () => ({
  recordAuditLog: async (entry: Record<string, unknown>) => {
    getCol("audit_logs").set(`AUD_${getCol("audit_logs").size + 1}`, entry);
  },
}));

import {
  executeInstituteCascadeDeletion,
  getInstituteDeletionImpactPreview,
} from "@/services/ghost-data/institute-cascade.service";

const superAdmin: SessionUser = {
  uid: "su_1",
  email: "su@certidesk.test",
  role: "super_admin",
  instituteId: null,
  studentId: null,
  permissions: [],
  mustChangePassword: false,
};

const instituteAdmin: SessionUser = {
  uid: "inst_admin_1",
  email: "admin@inst1.test",
  role: "institute_admin",
  instituteId: "inst_1",
  studentId: null,
  permissions: [],
  mustChangePassword: false,
};

describe("Institute Cascade Deletion & Referential Integrity", () => {
  beforeEach(() => {
    store.clear();
    deletedAuthUids.length = 0;
    revokedAuthUids.length = 0;

    getCol("institutes").set("inst_1", {
      id: "inst_1",
      name: "Alpha Academy",
      code: "INS-ALP-01",
      status: "active",
    });
    getCol("institutes").set("inst_2", {
      id: "inst_2",
      name: "Beta Institute",
      code: "INS-BET-02",
      status: "active",
    });

    // inst_1 owned records
    getCol("students").set("stu_1", { id: "stu_1", instituteId: "inst_1" });
    getCol("courses").set("crs_1", { id: "crs_1", instituteId: "inst_1" });
    getCol("batches").set("bat_1", { id: "bat_1", instituteId: "inst_1" });
    getCol("marksheets").set("ms_1", { id: "ms_1", instituteId: "inst_1" });
    getCol("certificates").set("cert_1", { id: "cert_1", instituteId: "inst_1" });
    getCol("wallet_transactions").set("wtx_1", { id: "wtx_1", instituteId: "inst_1" });
    getCol("admission_operations").set("inst_1_adm_1", {
      id: "adm_1",
      instituteId: "inst_1",
      studentId: "stu_1",
      authUid: "u_exclusive",
      studentCode: "ALP001",
      status: "completed",
    });

    // Exclusive user + Shared multi-institute user + Super Admin
    getCol("users").set("u_exclusive", {
      uid: "u_exclusive",
      email: "only1@inst1.test",
      role: "staff",
      instituteId: "inst_1",
    });
    getCol("users").set("u_shared_1", {
      uid: "u_shared_1",
      email: "shared@multi.test",
      role: "institute_admin",
      instituteId: "inst_1",
    });
    getCol("users").set("u_shared_2", {
      uid: "u_shared_2",
      email: "shared@multi.test",
      role: "institute_admin",
      instituteId: "inst_2",
    });
    getCol("users").set("su_1", {
      uid: "su_1",
      email: "su@certidesk.test",
      role: "super_admin",
      instituteId: null,
    });

    // inst_2 records that must remain untouched
    getCol("students").set("stu_inst2", { id: "stu_inst2", instituteId: "inst_2" });
  });

  it("produces read-only impact preview without deleting any records", async () => {
    const preview = await getInstituteDeletionImpactPreview("inst_1");
    expect(preview.instituteName).toBe("Alpha Academy");
    expect(preview.summary.students).toBe(1);
    expect(preview.summary.courses).toBe(1);
    expect(preview.summary.marksheets).toBe(1);
    expect(preview.summary.certificates).toBe(1);
    expect(preview.exclusiveAuthUidsToDelete).toEqual(["u_exclusive"]);
    expect(preview.preservedSharedOrSuperAdminUids).toEqual(["u_shared_1"]);
    expect(getCol("institutes").has("inst_1")).toBe(true);
  });

  it("blocks non-super-admin and mismatched confirmation names", async () => {
    await expect(
      executeInstituteCascadeDeletion({
        actor: instituteAdmin,
        instituteId: "inst_1",
        confirmationName: "Alpha Academy",
      })
    ).rejects.toThrow(/Only authorized Super Admins/);

    await expect(
      executeInstituteCascadeDeletion({
        actor: superAdmin,
        instituteId: "inst_1",
        confirmationName: "Wrong Name",
      })
    ).rejects.toThrow(/Confirmation name mismatch/);
  });

  it("cascades deletion cleanly while preserving shared auth, super admin, audit_logs, and other institutes", async () => {
    const result = await executeInstituteCascadeDeletion({
      actor: superAdmin,
      instituteId: "inst_1",
      confirmationName: "Alpha Academy",
      idempotencyKey: "idem_del_1",
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.stages.authDeletion).toBe("completed");
    expect(result.stages.firestoreDeletion).toBe("completed");
    expect(result.stages.finalVerification).toBe("passed");
    expect(result.totalRemainingRecords).toBe(0);
    expect(getCol("institutes").has("inst_1")).toBe(false);
    expect(getCol("students").has("stu_1")).toBe(false);
    expect(getCol("courses").has("crs_1")).toBe(false);
    expect(getCol("marksheets").has("ms_1")).toBe(false);
    expect(getCol("certificates").has("cert_1")).toBe(false);
    expect(getCol("admission_operations").has("inst_1_adm_1")).toBe(false);

    // Other institute & shared user & super admin & audit logs preserved
    expect(getCol("institutes").has("inst_2")).toBe(true);
    expect(getCol("students").has("stu_inst2")).toBe(true);
    expect(getCol("users").has("su_1")).toBe(true);
    expect(deletedAuthUids).toEqual(["u_exclusive"]);
    expect(revokedAuthUids).toEqual(["u_shared_1"]);
    expect(getCol("audit_logs").size).toBeGreaterThanOrEqual(2);

    // Idempotent retry returns same operationId without re-running
    const retry = await executeInstituteCascadeDeletion({
      actor: superAdmin,
      instituteId: "inst_1",
      confirmationName: "Alpha Academy",
      idempotencyKey: "idem_del_1",
    });
    expect(retry.operationId).toBe(result.operationId);
  });
});
