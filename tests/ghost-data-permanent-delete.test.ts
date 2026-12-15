import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/types/auth";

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
    listCollections: async () => [],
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
            const matches = Array.from(getCol(colName).entries())
              .filter(([, d]) => d[field] === value)
              .map(([id, data]) => ({
                id,
                data: () => structuredClone(data),
              }));
            return { empty: matches.length === 0, docs: matches };
          },
        }),
      }),
    }),
    recursiveDelete: async (ref: { path: string }) => {
      const [col, id] = ref.path.split("/");
      if (col && id) getCol(col).delete(id);
    },
  }),
}));

import {
  executeBulkCleanup,
  permanentlyDeleteQuarantinedRecord,
} from "@/services/ghost-data/cleanup.service";
import { GHOST_DATA_COLLECTIONS } from "@/config/ghost-data";

const superAdmin: SessionUser = {
  uid: "su-1",
  email: "su@certidesk.test",
  role: "super_admin",
  instituteId: null,
  studentId: null,
  permissions: [],
  mustChangePassword: false,
};

const instituteAdmin: SessionUser = {
  uid: "inst-1",
  email: "admin@inst.test",
  role: "institute_admin",
  instituteId: "inst_1",
  studentId: null,
  permissions: [],
  mustChangePassword: false,
};

describe("Ghost Data Permanent Deletion & Bulk Cleanup Queue", () => {
  beforeEach(() => {
    store.clear();
  });

  it("blocks non-super-admin from permanent deletion", async () => {
    await expect(
      permanentlyDeleteQuarantinedRecord({
        actor: instituteAdmin,
        quarantineId: "GDQ_1",
        reason: "Unauthorized attempt",
        confirmationText: "PERMANENTLY DELETE",
      })
    ).rejects.toThrow(/Only authorized Super Admins/);
  });

  it("enforces retention period unless approved bypass is set", async () => {
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    getCol(GHOST_DATA_COLLECTIONS.QUARANTINE).set("GDQ_RET", {
      id: "GDQ_RET",
      findingId: "FND_1",
      collectionName: "inquiries",
      originalPath: "inquiries/inq_1",
      recoveryStatus: "quarantined",
      expiresAt: future,
      relationshipMetadata: { relatedInstituteId: "inst_1" },
    });

    await expect(
      permanentlyDeleteQuarantinedRecord({
        actor: superAdmin,
        quarantineId: "GDQ_RET",
        reason: "Early delete attempt",
        confirmationText: "PERMANENTLY DELETE",
      })
    ).rejects.toThrow(/Retention period has not expired/);
  });

  it("permanently deletes expired quarantined record and writes audit log", async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    getCol(GHOST_DATA_COLLECTIONS.QUARANTINE).set("GDQ_EXP", {
      id: "GDQ_EXP",
      findingId: "FND_EXP",
      collectionName: "inquiries",
      originalPath: "inquiries/inq_exp",
      recoveryStatus: "quarantined",
      expiresAt: past,
      relationshipMetadata: { relatedInstituteId: "inst_1" },
    });
    getCol(GHOST_DATA_COLLECTIONS.FINDINGS).set("FND_EXP", {
      id: "FND_EXP",
      status: "quarantined",
    });

    const res = await permanentlyDeleteQuarantinedRecord({
      actor: superAdmin,
      quarantineId: "GDQ_EXP",
      reason: "Verified orphan past retention",
      confirmationText: "PERMANENTLY DELETE",
    });

    expect(res.recoveryStatus).toBe("permanently_deleted");
    expect(getCol("audit_logs").size).toBe(1);
    expect(getCol(GHOST_DATA_COLLECTIONS.FINDINGS).get("FND_EXP")?.status).toBe(
      "deleted"
    );
  });

  it("excludes protected findings from bulk cleanup and is idempotent", async () => {
    getCol(GHOST_DATA_COLLECTIONS.FINDINGS).set("FND_PROT", {
      id: "FND_PROT",
      cleanupEligibility: "protected",
      resourcePath: "fee_transactions/tx_1",
    });
    getCol(GHOST_DATA_COLLECTIONS.FINDINGS).set("FND_ELIG", {
      id: "FND_ELIG",
      scanId: "SCN_1",
      resourceType: "firestore_document",
      cleanupEligibility: "eligible",
      resourcePath: "inquiries/inq_2",
      relatedInstituteId: "inst_1",
      relatedUid: null,
      dependencyCount: 0,
      category: "confirmed_orphan",
    });
    getCol("inquiries").set("inq_2", { name: "Orphan Inquiry" });

    const first = await executeBulkCleanup({
      actor: superAdmin,
      findingIds: ["FND_PROT", "FND_ELIG"],
      action: "quarantine",
      reason: "Bulk orphan cleanup",
      idempotencyKey: "idem_bulk_001",
    });

    expect(first.skippedProtectedCount).toBe(1);
    expect(first.eligibleCount).toBe(1);
    expect(first.succeededIds).toEqual(["FND_ELIG"]);
    expect(first.status).toBe("completed");

    // Retry with same idempotencyKey returns exact same task without re-running
    const second = await executeBulkCleanup({
      actor: superAdmin,
      findingIds: ["FND_PROT", "FND_ELIG"],
      action: "quarantine",
      reason: "Bulk orphan cleanup",
      idempotencyKey: "idem_bulk_001",
    });

    expect(second.taskId).toBe(first.taskId);
  });
});
