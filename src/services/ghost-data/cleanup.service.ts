import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { generateId } from "@/lib/utils/ids";
import { DEFAULT_GHOST_DATA_SETTINGS, GHOST_DATA_COLLECTIONS } from "@/config/ghost-data";
import type {
  CleanupApprovalRequest,
  GhostDataFinding,
  QuarantineRecord,
} from "@/types/ghost-data";
import type { SessionUser } from "@/types/auth";

export function validateResourcePath(resourcePath: string): {
  valid: boolean;
  collectionName: string;
  documentId: string;
  reason?: string;
} {
  const parts = resourcePath.split("/").filter(Boolean);
  if (parts.length !== 2) {
    return {
      valid: false,
      collectionName: "",
      documentId: "",
      reason: "Invalid resource path format; expected collection/documentId.",
    };
  }
  const collectionName = parts[0] ?? "";
  const documentId = parts[1] ?? "";
  if (DEFAULT_GHOST_DATA_SETTINGS.protectedCollections.includes(collectionName)) {
    return {
      valid: false,
      collectionName,
      documentId,
      reason: `Collection '${collectionName}' is protected by compliance policy.`,
    };
  }
  return { valid: true, collectionName, documentId };
}

export async function listQuarantineRecords(
  limitCount = 100
): Promise<QuarantineRecord[]> {
  const db = getAdminFirestore();
  const snap = await db
    .collection(GHOST_DATA_COLLECTIONS.QUARANTINE)
    .orderBy("quarantinedAt", "desc")
    .limit(limitCount)
    .get();
  return snap.docs.map((d) => d.data() as QuarantineRecord);
}

export async function listApprovalRequests(
  limitCount = 50
): Promise<CleanupApprovalRequest[]> {
  const db = getAdminFirestore();
  const snap = await db
    .collection(GHOST_DATA_COLLECTIONS.APPROVALS)
    .orderBy("requestedAt", "desc")
    .limit(limitCount)
    .get();
  return snap.docs.map((d) => d.data() as CleanupApprovalRequest);
}

async function writeCleanupAuditLog(params: {
  actor: SessionUser;
  action: string;
  targetPath: string;
  details: Record<string, unknown>;
}) {
  await getAdminFirestore()
    .collection("audit_logs")
    .doc(generateId("AUD"))
    .set({
      action: params.action,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email ?? null,
      actorRole: params.actor.role,
      targetPath: params.targetPath,
      details: params.details,
      createdAt: new Date().toISOString(),
    });
}

/**
 * Quarantines a finding by backing up the document and its subcollections,
 * writing to `ghostDataQuarantine`, and deleting the original document.
 */
export async function quarantineFinding(params: {
  actor: SessionUser;
  findingId: string;
  reason: string;
  approvalId?: string | null;
}): Promise<QuarantineRecord> {
  const db = getAdminFirestore();
  const findingRef = db.collection(GHOST_DATA_COLLECTIONS.FINDINGS).doc(params.findingId);
  const findingSnap = await findingRef.get();

  if (!findingSnap.exists) {
    throw new Error(`Finding '${params.findingId}' not found.`);
  }

  const finding = findingSnap.data() as GhostDataFinding;
  if (finding.cleanupEligibility === "protected") {
    throw new Error(
      `Finding '${params.findingId}' is protected and cannot be quarantined.`
    );
  }

  const pathCheck = validateResourcePath(finding.resourcePath);
  if (!pathCheck.valid) {
    throw new Error(pathCheck.reason ?? "Invalid resource path.");
  }

  const targetRef = db.collection(pathCheck.collectionName).doc(pathCheck.documentId);
  const targetSnap = await targetRef.get();
  const originalData = targetSnap.exists
    ? (targetSnap.data() as Record<string, unknown>)
    : null;

  // Backup subcollections before deletion
  const subcollectionsBackup: QuarantineRecord["subcollectionsBackup"] = {};
  if (targetSnap.exists) {
    const subcols = await targetRef.listCollections();
    for (const subcol of subcols) {
      const subSnap = await subcol.limit(500).get();
      subcollectionsBackup[subcol.id] = subSnap.docs.map((d) => ({
        id: d.id,
        data: d.data() as Record<string, unknown>,
      }));
    }
  }

  const now = new Date();
  const expiresAt = new Date(
    now.getTime() +
      DEFAULT_GHOST_DATA_SETTINGS.quarantineRetentionDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const quarantineId = generateId("GDQ");
  const record: QuarantineRecord = {
    id: quarantineId,
    findingId: finding.id,
    scanId: finding.scanId,
    resourceType: finding.resourceType,
    originalPath: finding.resourcePath,
    collectionName: pathCheck.collectionName,
    documentId: pathCheck.documentId,
    originalData,
    subcollectionsBackup,
    relationshipMetadata: {
      relatedInstituteId: finding.relatedInstituteId,
      relatedUid: finding.relatedUid,
      dependencyCount: finding.dependencyCount,
      category: finding.category,
    },
    cleanupReason: params.reason,
    operatorUid: params.actor.uid,
    operatorEmail: params.actor.email ?? "unknown",
    approvalId: params.approvalId ?? null,
    approvedByUid: null,
    quarantinedAt: now.toISOString(),
    expiresAt,
    recoveryStatus: "quarantined",
  };

  // Persist backup first
  await db.collection(GHOST_DATA_COLLECTIONS.QUARANTINE).doc(quarantineId).set(record);

  // Recursively delete original document & subcollections
  if (targetSnap.exists) {
    await db.recursiveDelete(targetRef);
  }

  await findingRef.update({ status: "quarantined" });
  await writeCleanupAuditLog({
    actor: params.actor,
    action: "ghost_data.quarantine",
    targetPath: finding.resourcePath,
    details: { findingId: finding.id, quarantineId, reason: params.reason },
  });

  return record;
}

/**
 * Restores a quarantined record and its subcollections back to their original paths.
 */
export async function restoreQuarantineRecord(params: {
  actor: SessionUser;
  quarantineId: string;
}): Promise<QuarantineRecord> {
  const db = getAdminFirestore();
  const qRef = db.collection(GHOST_DATA_COLLECTIONS.QUARANTINE).doc(params.quarantineId);
  const qSnap = await qRef.get();

  if (!qSnap.exists) {
    throw new Error(`Quarantine record '${params.quarantineId}' not found.`);
  }

  const record = qSnap.data() as QuarantineRecord;
  if (record.recoveryStatus === "permanently_deleted") {
    throw new Error("Cannot restore a permanently deleted record.");
  }

  try {
    const targetRef = db.collection(record.collectionName).doc(record.documentId);
    if (record.originalData) {
      await targetRef.set(record.originalData);
    }

    for (const [subcolName, docs] of Object.entries(record.subcollectionsBackup ?? {})) {
      for (const subDoc of docs) {
        await targetRef.collection(subcolName).doc(subDoc.id).set(subDoc.data);
      }
    }

    const updated: Partial<QuarantineRecord> = {
      recoveryStatus: "restored",
      restoredAt: new Date().toISOString(),
      restoredByUid: params.actor.uid,
      restoreError: null,
    };
    await qRef.update(updated);
    await db
      .collection(GHOST_DATA_COLLECTIONS.FINDINGS)
      .doc(record.findingId)
      .update({ status: "restored" })
      .catch(() => undefined);

    await writeCleanupAuditLog({
      actor: params.actor,
      action: "ghost_data.restore",
      targetPath: record.originalPath,
      details: { quarantineId: record.id, findingId: record.findingId },
    });

    return { ...record, ...updated } as QuarantineRecord;
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Unknown restore error";
    await qRef.update({ recoveryStatus: "restore_failed", restoreError: errMsg });
    throw error;
  }
}

export async function updateFindingStatus(params: {
  actor: SessionUser;
  findingId: string;
  status: GhostDataFinding["status"];
}): Promise<void> {
  const db = getAdminFirestore();
  await db
    .collection(GHOST_DATA_COLLECTIONS.FINDINGS)
    .doc(params.findingId)
    .update({ status: params.status });

  await writeCleanupAuditLog({
    actor: params.actor,
    action: `ghost_data.finding_${params.status}`,
    targetPath: `ghostDataFindings/${params.findingId}`,
    details: { findingId: params.findingId, newStatus: params.status },
  });
}
