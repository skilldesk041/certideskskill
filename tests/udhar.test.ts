import { beforeEach, expect, it, vi } from "vitest";
import type { SessionUser } from "@/types/auth";
import { udharInput } from "@/lib/udhar";

const storage = new Map<string, Record<string, unknown>>();
function ref(path: string) {
  return {
    id: path.split("/").at(-1)!,
    path,
    collection: (name: string) => ({
      doc: (id = crypto.randomUUID()) => ref(path + "/" + name + "/" + id),
    }),
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => ({
    collection: (path: string) => ({ doc: (id: string) => ref(path + "/" + id) }),
    runTransaction: async (operation: (tx: unknown) => Promise<unknown>) => {
      const pending: (() => void)[] = [];
      type Ref = ReturnType<typeof ref>;
      const tx = {
        get: async (r: Ref) => {
          if (pending.length) throw new Error("Transaction reads must precede writes");
          const doc = storage.get(r.path);
          return {
            exists: Boolean(doc),
            data: () => doc,
            get: (key: string) => doc?.[key],
          };
        },
        set: (r: Ref, value: Record<string, unknown>, options?: { merge: boolean }) =>
          pending.push(() =>
            storage.set(
              r.path,
              options?.merge ? { ...storage.get(r.path), ...value } : value
            )
          ),
        update: (r: Ref, value: Record<string, unknown>) =>
          pending.push(() => storage.set(r.path, { ...storage.get(r.path), ...value })),
        create: (r: Ref, value: Record<string, unknown>) =>
          pending.push(() => storage.set(r.path, value)),
        delete: (r: Ref) => pending.push(() => storage.delete(r.path)),
      };
      const result = await operation(tx);
      pending.forEach((apply) => apply());
      return result;
    },
  }),
}));
vi.mock("@/lib/firebase/firestore", () => ({
  instituteAccountsCollection: () => ({ doc: (id: string) => ref("accounts/" + id) }),
}));
vi.mock("@/lib/security/session", () => ({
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
vi.mock("@/lib/security/tenant", () => ({
  resolveAuthorizedInstitute: (actor: SessionUser) => ({ id: actor.instituteId }),
}));
vi.mock("@/services/audit.service", () => ({ recordAuditLog: vi.fn() }));

import { writeUdhar } from "@/services/udhar.service";

const actor = {
  uid: "admin",
  role: "institute_admin",
  instituteId: "institute",
} as SessionUser;
const person = "udhar_ledgers/institute/people/person";
const account = "accounts/account";
const base = {
  personId: "person",
  accountId: "account",
  method: "cash",
  date: "2026-01-01",
};

beforeEach(() => {
  storage.clear();
  storage.set(person, { id: "person", given: 0, recovered: 0 });
  storage.set(account, {
    instituteId: "institute",
    ledgerBalancePaise: 90000,
    status: "active",
  });
});

it("reschedules a reminder, keeps a contact history, and removes completed reminders", async () => {
  const reminder = {
    action: "followup",
    personId: "person",
    scheduledAt: "2026-07-01T10:00:00Z",
    promisedDate: "",
    remindMinutes: 60,
    status: "Pending",
    notes: "First call",
  };
  const result = await writeUdhar(actor, udharInput.parse(reminder));
  const path = "udhar_ledgers/institute/pending_followups/" + result.id;
  expect(storage.get(path)?.remindMinutes).toBe(60);
  await writeUdhar(
    actor,
    udharInput.parse({
      ...reminder,
      followupId: result.id,
      status: "Promised to Pay",
      scheduledAt: "2026-07-02T10:00:00Z",
      promisedDate: "2026-07-02",
      notes: "Payment promised",
    })
  );
  expect(storage.get(path)?.scheduledAt).toBe("2026-07-02T10:00:00Z");
  await writeUdhar(
    actor,
    udharInput.parse({ ...reminder, followupId: result.id, status: "Completed" })
  );
  expect(storage.has(path)).toBe(false);
  expect([...storage.keys()].filter((key) => key.includes("/history/"))).toHaveLength(3);
});

it("posts, allocates, reverses, and retries without double-counting cash or income", async () => {
  const giveId = crypto.randomUUID();
  const give = udharInput.parse({
    ...base,
    action: "give",
    requestId: giveId,
    amountPaise: 10000,
    dueDate: "2026-02-01",
    reference: "R-100",
  });
  await writeUdhar(actor, give);
  await writeUdhar(actor, give);
  expect(storage.get(account)?.ledgerBalancePaise).toBe(80000);
  await expect(
    writeUdhar(actor, udharInput.parse({ ...give, requestId: crypto.randomUUID() }))
  ).rejects.toMatchObject({ code: "DUPLICATE_REFERENCE" });
  const recovery = udharInput.parse({
    ...base,
    action: "recover",
    requestId: crypto.randomUUID(),
    dueId: giveId,
    amountPaise: 4000,
  });
  await writeUdhar(actor, recovery);
  expect(storage.get(account)?.ledgerBalancePaise).toBe(84000);
  expect(storage.get(person)).toMatchObject({ given: 10000, recovered: 4000 });
  await expect(
    writeUdhar(
      actor,
      udharInput.parse({ ...recovery, requestId: crypto.randomUUID(), amountPaise: 6001 })
    )
  ).rejects.toMatchObject({ code: "OVERPAYMENT" });
  const reverse = (id: string) =>
    udharInput.parse({
      action: "reverse",
      personId: "person",
      requestId: crypto.randomUUID(),
      transactionId: id,
      notes: "Correction",
    });
  await expect(writeUdhar(actor, reverse(giveId))).rejects.toMatchObject({
    code: "ALLOCATED_DUE",
  });
  if (recovery.action !== "recover") throw Error("invalid fixture");
  await writeUdhar(actor, reverse(recovery.requestId));
  await writeUdhar(actor, reverse(giveId));
  expect(storage.get(account)?.ledgerBalancePaise).toBe(90000);
  expect(storage.get(person)).toMatchObject({ given: 0, recovered: 0 });
  expect(
    [...storage.keys()].some(
      (key) => key.includes("instituteLedgerEntries") || key.includes("fee_payments")
    )
  ).toBe(false);
});

it("rejects other institutes and staff without posting permission", async () => {
  const input = udharInput.parse({
    ...base,
    action: "give",
    requestId: crypto.randomUUID(),
    amountPaise: 1000,
    dueDate: "2026-02-01",
  });
  storage.set(account, {
    instituteId: "different",
    ledgerBalancePaise: 90000,
    status: "active",
  });
  await expect(writeUdhar(actor, input)).rejects.toMatchObject({
    code: "ACCOUNT_NOT_FOUND",
  });
  await expect(
    writeUdhar({ ...actor, role: "staff", permissions: ["udhar:read"] }, input)
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(storage.get(person)?.given).toBe(0);
});
