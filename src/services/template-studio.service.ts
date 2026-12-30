import "server-only";
import { createHash } from "node:crypto";
import { MARKSHEET_DESIGNS } from "@/lib/pdf/marksheet-document";
import type { CollectionReference, Transaction } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { AuthError } from "@/lib/security/session";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "./audit.service";
import { validateCertificateBeforeExport } from "@/lib/pdf/certificate-validation";
import type { SessionUser } from "@/types/auth";
import { buildSbciNavyGoldTemplate } from "@/lib/pdf/certificate-presets";
import {
  buildRoyalAcademicTemplate,
  ROYAL_ACADEMIC_ID,
  ROYAL_ACADEMIC_KEY,
} from "@/lib/pdf/royal-academic";
import type {
  CertificateTemplateRecord,
  ActiveCertificateTemplate,
  MarksheetTemplateRecord,
} from "@/types/templates";

interface CertificateTemplateSelection {
  active: ActiveCertificateTemplate;
  legacy: ActiveCertificateTemplate;
}

export type CertificateTemplateAction =
  "duplicate" | "publish" | "activate" | "archive" | "delete";

function selectionRef() {
  return getAdminFirestore().collection("certificate_template_selection").doc("global");
}

function versionRef({ templateId, version }: ActiveCertificateTemplate) {
  return getAdminFirestore()
    .collection("certificate_template_versions")
    .doc(`${templateId}--${version}`);
}

function pointer(template: CertificateTemplateRecord): ActiveCertificateTemplate {
  return { templateId: template.id, version: template.version };
}

function builtInTemplate(id: string) {
  const standard = buildDefaultCertificateTemplate();
  if (id === standard.id) return standard;
  if (id === ROYAL_ACADEMIC_ID) return buildRoyalAcademicTemplate();
  return undefined;
}

function inheritedTemplate(templates: CertificateTemplateRecord[]) {
  return (
    templates
      .filter((template) => !template.deletedAt && template.status === "published")
      .sort(
        (a, b) =>
          (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.id.localeCompare(b.id)
      )[0] ?? buildDefaultCertificateTemplate()
  );
}

async function readSelection(tx: Transaction) {
  const saved = (await tx.get(selectionRef())).data() as
    CertificateTemplateSelection | undefined;
  if (saved) return { saved };
  const published = await tx.get(certTemplatesCol().where("status", "==", "published"));
  const baseline = inheritedTemplate(
    published.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
  );
  return { baseline };
}

function initializeSelection(tx: Transaction, baseline: CertificateTemplateRecord) {
  const selection = { active: pointer(baseline), legacy: pointer(baseline) };
  tx.set(versionRef(selection.active), baseline);
  tx.set(selectionRef(), selection);
  return selection;
}

function certTemplatesCol() {
  return getAdminFirestore().collection(
    "certificateTemplates"
  ) as CollectionReference<CertificateTemplateRecord>;
}

function marksheetTemplatesCol() {
  return getAdminFirestore().collection(
    "marksheetTemplates"
  ) as CollectionReference<MarksheetTemplateRecord>;
}

export function buildDefaultCertificateTemplate(
  actorUid = "system"
): CertificateTemplateRecord {
  return buildSbciNavyGoldTemplate(actorUid);
}

export function buildDefaultMarksheetTemplate(
  actorUid = "system"
): MarksheetTemplateRecord {
  const now = new Date().toISOString();
  return {
    id: "TPL_MKS_STANDARD_A4",
    name: "Standard Academic Marksheet A4",
    orientation: "portrait",
    headerTitle: "STATEMENT OF MARKS & ACADEMIC TRANSCRIPT",
    footerNote: "Electronically generated transcript verified via CertiDesk Pro QR code.",
    watermarkText: "OFFICIAL TRANSCRIPT",
    columns: [
      { key: "subjectName", label: "Subject", widthPercent: 40, align: "left" },
      { key: "maxMarks", label: "Max", widthPercent: 15, align: "center" },
      { key: "passingMarks", label: "Pass", widthPercent: 15, align: "center" },
      { key: "obtainedMarks", label: "Obtained", widthPercent: 15, align: "center" },
      { key: "status", label: "Result", widthPercent: 15, align: "center" },
    ],
    status: "published",
    version: 1,
    updatedBy: actorUid,
    createdAt: now,
    updatedAt: now,
  };
}

function toIsoSafe(val: unknown): string {
  if (typeof val === "string") return val;
  if (val && typeof (val as { toDate?: () => Date }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

export async function getCertificateTemplateGallery() {
  const [snap, selection] = await Promise.all([
    certTemplatesCol().get(),
    selectionRef().get(),
  ]);
  const records = await Promise.all(
    snap.docs.map(async (d) => {
      const data = d.data();
      const normalized = {
        ...data,
        id: data.id || d.id,
        elements: Array.isArray(data.elements) ? data.elements : [],
        createdAt: toIsoSafe(data.createdAt),
        updatedAt: toIsoSafe(data.updatedAt),
      };
      return hydrateTemplateAssets(normalized);
    })
  );
  const active =
    (selection.data() as CertificateTemplateSelection | undefined)?.active ??
    pointer(inheritedTemplate(records));
  const templates = [
    ...records.filter((record) => !record.deletedAt),
    ...[buildDefaultCertificateTemplate(), buildRoyalAcademicTemplate()].filter(
      (item) => !records.some(({ id }) => id === item.id)
    ),
  ];
  const current = templates.find(
    ({ id, version }) => id === active.templateId && version === active.version
  );
  const activeVersion =
    current ??
    ((await versionRef(active).get()).data() as CertificateTemplateRecord | undefined);
  return {
    templates,
    active,
    activeVersion: activeVersion ? await hydrateTemplateAssets(activeVersion) : undefined,
  };
}

export async function listCertificateTemplates(): Promise<CertificateTemplateRecord[]> {
  return (await getCertificateTemplateGallery()).templates;
}

export async function getLegacyCertificateTemplate(): Promise<CertificateTemplateRecord> {
  const saved = (await selectionRef().get()).data() as
    CertificateTemplateSelection | undefined;
  if (saved) {
    const version = (await versionRef(saved.legacy).get()).data() as
      CertificateTemplateRecord | undefined;
    if (version) return version;
  }
  const published = await certTemplatesCol().where("status", "==", "published").get();
  return inheritedTemplate(published.docs.map((doc) => ({ ...doc.data(), id: doc.id })));
}

export async function getCurrentCertificateTemplate() {
  const saved = (await selectionRef().get()).data() as
    CertificateTemplateSelection | undefined;
  if (saved) {
    const template = (await versionRef(saved.active).get()).data() as
      CertificateTemplateRecord | undefined;
    if (!template)
      throw new AuthError(
        409,
        "ACTIVE_TEMPLATE_MISSING",
        "The active certificate version is unavailable."
      );
    return hydrateTemplateAssets(template);
  }
  const published = await certTemplatesCol().where("status", "==", "published").get();
  return hydrateTemplateAssets(
    inheritedTemplate(published.docs.map((doc) => ({ ...doc.data(), id: doc.id })))
  );
}

export async function readIssuanceCertificateTemplate(tx: Transaction) {
  const state = await readSelection(tx);
  if (state.baseline) {
    const baseline = state.baseline;
    return { template: baseline, initialize: () => initializeSelection(tx, baseline) };
  }
  const template = (await tx.get(versionRef(state.saved!.active))).data() as
    CertificateTemplateRecord | undefined;
  if (!template)
    throw new AuthError(
      409,
      "ACTIVE_TEMPLATE_MISSING",
      "The active certificate version is unavailable."
    );
  return { template, initialize: () => undefined };
}

const ASSET_PREFIX = "__asset__:";
const ASSET_CHUNK_SIZE = 700_000;
const INLINE_DOC_THRESHOLD = 850_000;

function certAssetsCol(templateId: string) {
  return certTemplatesCol().doc(templateId).collection("assets");
}

function deflateLargeTemplateAssets(
  template: CertificateTemplateRecord,
  tx: Transaction
): CertificateTemplateRecord {
  const byteSize = Buffer.byteLength(JSON.stringify(template), "utf8");
  if (byteSize <= INLINE_DOC_THRESHOLD) return template;
  const col = certAssetsCol(template.id);
  const nextElements = template.elements.map((el) => {
    const content = typeof el.content === "string" ? el.content : "";
    if (!content.startsWith("data:image/") || content.length <= 20_000) {
      return el;
    }
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 24);
    const totalChunks = Math.ceil(content.length / ASSET_CHUNK_SIZE);
    for (let i = 0; i < totalChunks; i += 1) {
      const slice = content.slice(i * ASSET_CHUNK_SIZE, (i + 1) * ASSET_CHUNK_SIZE);
      tx.set(col.doc(`${hash}_${i}`), {
        hash,
        index: i,
        totalChunks,
        data: slice,
      });
    }
    return { ...el, content: `${ASSET_PREFIX}${hash}:${totalChunks}` };
  });
  return { ...template, elements: nextElements };
}

async function hydrateTemplateAssets(
  template: CertificateTemplateRecord
): Promise<CertificateTemplateRecord> {
  const hasRefs = template.elements.some(
    (el) => typeof el.content === "string" && el.content.startsWith(ASSET_PREFIX)
  );
  if (!hasRefs) return template;
  const col = certAssetsCol(template.id);
  const cache = new Map<string, string>();
  const nextElements = await Promise.all(
    template.elements.map(async (el) => {
      if (typeof el.content !== "string" || !el.content.startsWith(ASSET_PREFIX)) {
        return el;
      }
      const marker = el.content.slice(ASSET_PREFIX.length);
      if (cache.has(marker)) return { ...el, content: cache.get(marker)! };
      const [hash, countStr] = marker.split(":");
      const count = Math.max(1, Number(countStr) || 1);
      const snaps = await Promise.all(
        Array.from({ length: count }, (_, idx) => col.doc(`${hash}_${idx}`).get())
      );
      const combined = snaps.map((s) => String(s.data()?.data ?? "")).join("");
      cache.set(marker, combined);
      return { ...el, content: combined };
    })
  );
  return { ...template, elements: nextElements };
}

export async function getCertificateTemplateById(
  templateId: string
): Promise<CertificateTemplateRecord> {
  const snap = await certTemplatesCol().doc(templateId).get();
  if (snap.exists && snap.data()) {
    return hydrateTemplateAssets(snap.data()!);
  }
  if (templateId === ROYAL_ACADEMIC_ID) return buildRoyalAcademicTemplate();
  if (
    templateId === "TPL_CERT_CLASSIC_A4" ||
    templateId === "TPL_CERT_SBCI_NAVY_GOLD" ||
    templateId === "classic" ||
    templateId === "modern" ||
    templateId === "merit"
  ) {
    return buildDefaultCertificateTemplate();
  }
  throw new AuthError(404, "TEMPLATE_NOT_FOUND", "Certificate template not found.");
}

export async function saveCertificateTemplate(
  actor: SessionUser,
  input: Partial<CertificateTemplateRecord> & { name: string }
): Promise<CertificateTemplateRecord> {
  if (actor.role !== "super_admin") {
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  }
  const now = new Date().toISOString();
  const id = input.id || generateId("TPL_CERT");
  if (id === ROYAL_ACADEMIC_ID && input.presetKey !== ROYAL_ACADEMIC_KEY) {
    throw new AuthError(
      400,
      "INVALID_PRESET",
      "Royal Academic must retain its layout preset."
    );
  }
  const record = await getAdminFirestore().runTransaction(async (tx) => {
    const [existingSnap, selection] = await Promise.all([
      tx.get(certTemplatesCol().doc(id)),
      readSelection(tx),
    ]);
    const existing = existingSnap.data() ?? builtInTemplate(id);
    if (existing?.deletedAt)
      throw new AuthError(404, "TEMPLATE_NOT_FOUND", "This template was deleted.");
    const next: CertificateTemplateRecord = {
      ...buildDefaultCertificateTemplate(actor.uid),
      ...existing,
      ...input,
      id,
      version: (existing?.version ?? 0) + 1,
      updatedBy: actor.uid,
      updatedAt: now,
    };
    const activeId = selection.saved?.active.templateId ?? selection.baseline?.id;
    if (activeId === id && next.status === "archived") {
      throw new AuthError(
        409,
        "TEMPLATE_ACTIVE",
        "Activate another published template before archiving this template."
      );
    }
    const state = selection.saved ?? initializeSelection(tx, selection.baseline!);
    const stored = deflateLargeTemplateAssets(next, tx);
    tx.set(certTemplatesCol().doc(id), stored);
    if (next.status === "published") {
      const active = pointer(next);
      tx.set(versionRef(active), stored);
      tx.set(selectionRef(), { ...state, active });
    }
    await recordAuditLog(
      {
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: null,
        targetId: id,
        metadata: { certificateTemplateAction: "save", version: next.version },
      },
      tx
    );
    return next;
  });
  return record;
}

export async function manageCertificateTemplate(
  actor: SessionUser,
  id: string,
  version: number,
  action: CertificateTemplateAction
) {
  if (actor.role !== "super_admin")
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  const duplicateId = action === "duplicate" ? generateId("TPL_CERT") : id;
  const now = new Date().toISOString();
  const result = await getAdminFirestore().runTransaction(async (tx) => {
    const [doc, state] = await Promise.all([
      tx.get(certTemplatesCol().doc(id)),
      readSelection(tx),
    ]);
    const template = doc.data() ?? builtInTemplate(id);
    if (!template || template.deletedAt)
      throw new AuthError(404, "TEMPLATE_NOT_FOUND", "Certificate template not found.");
    if (template.version !== version)
      throw new AuthError(
        409,
        "TEMPLATE_CHANGED",
        "The template changed. Refresh the gallery and try again."
      );
    const activeId = state.saved?.active.templateId ?? state.baseline?.id;
    if ((action === "archive" || action === "delete") && activeId === id) {
      throw new AuthError(
        409,
        "TEMPLATE_ACTIVE",
        "Activate another published template before removing this template."
      );
    }
    if (action === "activate" || action === "publish") {
      if (action === "activate" && template.status !== "published")
        throw new AuthError(
          409,
          "TEMPLATE_NOT_PUBLISHED",
          "Publish this template before activating it."
        );
      const { valid, errors } = validateCertificateBeforeExport({ template });
      if (!valid) throw new AuthError(400, "PRINT_VALIDATION_FAILED", errors.join(" "));
    }
    const selection = state.saved ?? initializeSelection(tx, state.baseline!);
    if (action === "activate") {
      const active = pointer(template);
      if (
        active.templateId !== selection.active.templateId ||
        active.version !== selection.active.version
      ) {
        tx.set(versionRef(active), deflateLargeTemplateAssets(template, tx));
      }
      tx.set(selectionRef(), { ...selection, active });
      await recordAuditLog(
        {
          action: "INSTITUTE_UPDATED",
          actorUid: actor.uid,
          actorRole: actor.role,
          instituteId: null,
          targetId: id,
          metadata: { certificateTemplateAction: action, version },
        },
        tx
      );
      return active;
    }
    const next: CertificateTemplateRecord = {
      ...template,
      id: duplicateId,
      version: action === "duplicate" ? 1 : version + 1,
      updatedAt: now,
      updatedBy: actor.uid,
      status:
        action === "duplicate"
          ? "draft"
          : action === "publish"
            ? "published"
            : "archived",
      ...(action === "duplicate"
        ? { name: `${template.name.slice(0, 113)} (Copy)`, createdAt: now }
        : {}),
      ...(action === "delete" ? { deletedAt: now } : {}),
    };
    const stored = deflateLargeTemplateAssets(next, tx);
    tx.set(certTemplatesCol().doc(next.id), stored);
    if (action === "publish") {
      const active = pointer(next);
      tx.set(versionRef(active), stored);
      tx.set(selectionRef(), { ...selection, active });
    }
    await recordAuditLog(
      {
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: null,
        targetId: next.id,
        metadata: {
          certificateTemplateAction: action,
          version: next.version,
          sourceTemplateId: id,
        },
      },
      tx
    );
    return pointer(next);
  });
  return result;
}

export function buildDefaultMarksheetPresets(
  actorUid = "system"
): MarksheetTemplateRecord[] {
  const base = buildDefaultMarksheetTemplate(actorUid);
  return MARKSHEET_DESIGNS.map(([design, name, id], index) => ({
    ...base,
    id,
    name,
    design,
    status: index === 0 ? "published" : "draft",
    orientation: ["royal", "skill", "corporate"].includes(design)
      ? "landscape"
      : "portrait",
    font: ["royal", "heritage", "ledger", "classic"].includes(design) ? "serif" : "sans",
    rowSpacing: design === "ledger" ? 1.5 : 2,
  }));
}

const marksheetSelection = () =>
  getAdminFirestore().collection("marksheet_template_selection").doc("global");
const marksheetVersion = ({ templateId, version }: ActiveCertificateTemplate) =>
  getAdminFirestore()
    .collection("marksheet_template_versions")
    .doc(`${templateId}--${version}`);
const marksheetPointer = ({ id, version }: MarksheetTemplateRecord) => ({
  templateId: id,
  version,
});
const marksheetBaseline = (records: MarksheetTemplateRecord[]) =>
  records
    .filter((row) => row.status === "published" && !row.deletedAt)
    .sort(
      (a, b) =>
        (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.id.localeCompare(b.id)
    )[0] ?? buildDefaultMarksheetPresets()[0]!;

export async function listMarksheetTemplates(): Promise<MarksheetTemplateRecord[]> {
  const snap = await marksheetTemplatesCol().get();
  const existing = snap.docs.map((doc) => doc.data());
  return [
    ...existing.filter((row) => !row.deletedAt),
    ...buildDefaultMarksheetPresets().filter(
      (preset) => !existing.some((row) => row.id === preset.id)
    ),
  ];
}

async function readMarksheetSelection(tx: Transaction) {
  const saved = (await tx.get(marksheetSelection())).data() as
    CertificateTemplateSelection | undefined;
  if (saved) return { selection: saved, initialize: () => undefined };
  const query = await tx.get(marksheetTemplatesCol().where("status", "==", "published"));
  const baseline = marksheetBaseline(query.docs.map((doc) => doc.data()));
  const selection = {
    active: marksheetPointer(baseline),
    legacy: marksheetPointer(baseline),
  };
  return {
    selection,
    initialize: () => {
      tx.set(marksheetVersion(selection.legacy), baseline);
      tx.set(marksheetSelection(), selection);
    },
  };
}

export async function readIssuanceMarksheetTemplate(tx: Transaction) {
  const state = await readMarksheetSelection(tx);
  return { version: state.selection.active, initialize: state.initialize };
}

export async function getSavedMarksheetTemplate(version: ActiveCertificateTemplate) {
  const saved = (await marksheetVersion(version).get()).data() as
    MarksheetTemplateRecord | undefined;
  if (!saved)
    throw new AuthError(
      409,
      "MARKSHEET_VERSION_MISSING",
      "The issued marksheet template version is unavailable."
    );
  return saved;
}

export async function getActiveMarksheetTemplate(
  legacy = false
): Promise<MarksheetTemplateRecord> {
  const saved = (await marksheetSelection().get()).data() as
    CertificateTemplateSelection | undefined;
  if (saved) return getSavedMarksheetTemplate(legacy ? saved.legacy : saved.active);
  const query = await marksheetTemplatesCol().where("status", "==", "published").get();
  return marksheetBaseline(query.docs.map((doc) => doc.data()));
}

export async function getMarksheetTemplateById(
  id: string
): Promise<MarksheetTemplateRecord> {
  const record =
    (await marksheetTemplatesCol().doc(id).get()).data() ??
    buildDefaultMarksheetPresets().find((preset) => preset.id === id);
  if (!record || record.deletedAt)
    throw new AuthError(404, "TEMPLATE_NOT_FOUND", "Marksheet template not found.");
  return record;
}

export async function saveMarksheetTemplate(
  actor: SessionUser,
  input: Partial<MarksheetTemplateRecord> & { name: string }
) {
  if (actor.role !== "super_admin")
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  const id = input.id || generateId("TPL_MKS");
  const ref = marksheetTemplatesCol().doc(id);
  return getAdminFirestore().runTransaction(async (tx) => {
    const existing =
      (await tx.get(ref)).data() ??
      buildDefaultMarksheetPresets().find((row) => row.id === id);
    const state = await readMarksheetSelection(tx);
    if (existing?.deletedAt)
      throw new AuthError(404, "TEMPLATE_NOT_FOUND", "Marksheet template was deleted.");
    if (state.selection.active.templateId === id && input.status === "archived")
      throw new AuthError(
        409,
        "TEMPLATE_ACTIVE",
        "Activate another marksheet template first."
      );
    const record: MarksheetTemplateRecord = {
      ...buildDefaultMarksheetTemplate(actor.uid),
      ...existing,
      ...input,
      id,
      version: (existing?.version ?? 0) + 1,
      updatedBy: actor.uid,
      updatedAt: new Date().toISOString(),
    };
    state.initialize();
    tx.set(ref, record);
    await auditMarksheetTemplate(actor, tx, record, "save");
    return record;
  });
}

async function auditMarksheetTemplate(
  actor: SessionUser,
  tx: Transaction,
  record: MarksheetTemplateRecord,
  action: string
) {
  await recordAuditLog(
    {
      action: "INSTITUTE_UPDATED",
      actorUid: actor.uid,
      actorRole: actor.role,
      instituteId: null,
      targetId: record.id,
      metadata: { marksheetTemplateAction: action, version: record.version },
    },
    tx
  );
}

export async function manageMarksheetTemplate(
  actor: SessionUser,
  id: string,
  version: number,
  action: CertificateTemplateAction
) {
  if (actor.role !== "super_admin")
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  const ref = marksheetTemplatesCol().doc(id);
  return getAdminFirestore().runTransaction(async (tx) => {
    const record =
      (await tx.get(ref)).data() ??
      buildDefaultMarksheetPresets().find((row) => row.id === id);
    const state = await readMarksheetSelection(tx);
    if (!record || record.deletedAt)
      throw new AuthError(404, "TEMPLATE_NOT_FOUND", "Marksheet template not found.");
    if (record.version !== version)
      throw new AuthError(
        409,
        "TEMPLATE_CHANGED",
        "Refresh the gallery before retrying."
      );
    if (
      (action === "archive" || action === "delete") &&
      state.selection.active.templateId === id
    )
      throw new AuthError(
        409,
        "TEMPLATE_ACTIVE",
        "Activate another marksheet template first."
      );
    if (action === "activate" && record.status !== "published")
      throw new AuthError(409, "UNPUBLISHED_TEMPLATE", "Publish the template first.");
    state.initialize();
    if (action === "activate") {
      const active = marksheetPointer(record);
      if (
        state.selection.active.templateId !== id ||
        state.selection.active.version !== version
      )
        tx.set(marksheetVersion(active), record);
      tx.set(marksheetSelection(), { ...state.selection, active });
      await auditMarksheetTemplate(actor, tx, record, action);
      return active;
    }
    const now = new Date().toISOString();
    const next: MarksheetTemplateRecord = {
      ...record,
      version: version + 1,
      updatedAt: now,
      updatedBy: actor.uid,
      status:
        action === "publish"
          ? "published"
          : action === "duplicate"
            ? "draft"
            : "archived",
      ...(action === "duplicate"
        ? {
            id: generateId("TPL_MKS"),
            name: record.name.slice(0, 113) + " (Copy)",
            version: 1,
            createdAt: now,
          }
        : {}),
      ...(action === "delete" ? { deletedAt: now } : {}),
    };
    tx.set(marksheetTemplatesCol().doc(next.id), next);
    await auditMarksheetTemplate(actor, tx, next, action);
    return marksheetPointer(next);
  });
}
