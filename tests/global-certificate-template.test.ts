import { beforeEach, expect, it, vi } from "vitest";
import type { Transaction } from "firebase-admin/firestore";
import type { SessionUser } from "@/types/auth";
import type { CertificateTemplateRecord } from "@/types/templates";

const documents = new Map<string, unknown>();
type Reference = { get: () => Promise<unknown>; path?: string };

function collection(name: string) {
  return {
    doc: (id: string) => {
      const path = `${name}/${id}`;
      return {
        path,
        get: async () => ({ data: () => structuredClone(documents.get(path)) }),
      };
    },
    where: () => ({
      get: async () => ({
        docs: [...documents.entries()]
          .filter(
            ([path, data]) =>
              path.startsWith(`${name}/`) &&
              (data as CertificateTemplateRecord).status === "published"
          )
          .map(([path, data]) => ({
            id: path.split("/")[1],
            data: () => structuredClone(data),
          })),
      }),
    }),
  };
}

async function runTransaction<T>(operation: (tx: Transaction) => Promise<T>) {
  const pending = new Map<string, unknown>();
  const tx = {
    get: (ref: Reference) => {
      expect(pending.size, "All transaction reads must precede writes").toBe(0);
      return ref.get();
    },
    set: (ref: Reference, data: unknown) => pending.set(ref.path!, structuredClone(data)),
  } as unknown as Transaction;
  const result = await operation(tx);
  for (const [path, data] of pending) documents.set(path, data);
  return result;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => ({ collection, runTransaction }),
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
vi.mock("@/services/audit.service", () => ({ recordAuditLog: vi.fn() }));

import {
  buildDefaultCertificateTemplate,
  getCurrentCertificateTemplate,
  getLegacyCertificateTemplate,
  manageCertificateTemplate,
  readIssuanceCertificateTemplate,
  saveCertificateTemplate,
  buildDefaultMarksheetPresets,
  getActiveMarksheetTemplate,
  getSavedMarksheetTemplate,
  manageMarksheetTemplate,
  readIssuanceMarksheetTemplate,
  saveMarksheetTemplate,
} from "@/services/template-studio.service";

const actor = { uid: "admin", role: "super_admin" } as SessionUser;

it("pins the marksheet design across template activation, edits, and archival", async () => {
  const [baseline, candidate] = buildDefaultMarksheetPresets();
  const current = { ...baseline!, status: "published" };
  const next = { ...candidate!, status: "published" };
  documents.set(`marksheetTemplates/${current.id}`, current);
  documents.set(`marksheetTemplates/${next.id}`, next);
  const first = await runTransaction(async (tx) => {
    const state = await readIssuanceMarksheetTemplate(tx);
    state.initialize();
    return state.version;
  });
  const alternative = first.templateId === current.id ? next : current;
  await manageMarksheetTemplate(actor, alternative.id, 1, "activate");
  await saveMarksheetTemplate(actor, {
    id: alternative.id,
    name: "Edited marksheet",
    status: "published",
  });
  await expect(getActiveMarksheetTemplate()).resolves.toMatchObject({
    id: alternative.id,
    version: 1,
  });
  await manageMarksheetTemplate(actor, first.templateId, 1, "archive");
  await expect(getSavedMarksheetTemplate(first)).resolves.toMatchObject({
    id: first.templateId,
    version: 1,
    status: "published",
  });
});
const template = (
  id: string,
  updatedAt: string,
  status: CertificateTemplateRecord["status"] = "published"
) => ({ ...buildDefaultCertificateTemplate(), id, updatedAt, status });

beforeEach(() => {
  documents.clear();
  documents.set("certificateTemplates/old", template("old", "2026-12-02"));
  documents.set("certificateTemplates/next", template("next", "2026-12-01"));
  documents.set("certificateTemplates/draft", template("draft", "2026-12-03", "draft"));
});

it("switches issuance atomically and keeps the inherited and activated designs pinned across edits", async () => {
  await expect(getCurrentCertificateTemplate()).resolves.toMatchObject({
    id: "old",
    version: 1,
  });
  await manageCertificateTemplate(actor, "next", 1, "activate");
  const issued = await runTransaction(
    async (tx) => (await readIssuanceCertificateTemplate(tx)).template
  );
  expect(issued).toMatchObject({ id: "next", version: 1 });

  await saveCertificateTemplate(actor, {
    id: "next",
    name: "Edited",
    status: "published",
  });
  expect(await getCurrentCertificateTemplate()).toMatchObject({ id: "next", version: 2 });
  await expect(
    manageCertificateTemplate(actor, "next", 2, "delete")
  ).rejects.toMatchObject({ code: "TEMPLATE_ACTIVE" });
  await manageCertificateTemplate(actor, "next", 2, "activate");
  await expect(getCurrentCertificateTemplate()).resolves.toMatchObject({
    name: "Edited",
    version: 2,
  });
  await expect(getLegacyCertificateTemplate()).resolves.toMatchObject({
    id: "old",
    version: 1,
  });
  expect(documents.get("certificate_template_versions/next--1")).toEqual(issued);
  expect(documents.get("certificate_template_selection/global")).toEqual({
    active: { templateId: "next", version: 2 },
    legacy: { templateId: "old", version: 1 },
  });
});

it("requires publishing before activation and prevents stale or unauthorized changes", async () => {
  await expect(
    manageCertificateTemplate(actor, "draft", 1, "activate")
  ).rejects.toMatchObject({ code: "TEMPLATE_NOT_PUBLISHED" });
  await expect(
    manageCertificateTemplate(
      { ...actor, role: "institute_admin" },
      "next",
      1,
      "activate"
    )
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await manageCertificateTemplate(actor, "draft", 1, "publish");
  await expect(getCurrentCertificateTemplate()).resolves.toMatchObject({
    id: "draft",
    version: 2,
  });
  await expect(
    manageCertificateTemplate(actor, "draft", 1, "activate")
  ).rejects.toMatchObject({ code: "TEMPLATE_CHANGED" });
  await manageCertificateTemplate(actor, "draft", 2, "activate");
  const copy = await manageCertificateTemplate(actor, "draft", 2, "duplicate");
  expect(documents.get(`certificateTemplates/${copy.templateId}`)).toMatchObject({
    status: "draft",
    version: 1,
  });
  await manageCertificateTemplate(actor, "old", 1, "archive");
  await manageCertificateTemplate(actor, "old", 2, "delete");
  await expect(getLegacyCertificateTemplate()).resolves.toMatchObject({
    id: "old",
    status: "published",
  });
});
