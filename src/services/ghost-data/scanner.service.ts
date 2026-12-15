import "server-only";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import { generateId } from "@/lib/utils/ids";
import {
  COLLECTION_RELATIONSHIP_RULES,
  DEFAULT_GHOST_DATA_SETTINGS,
  GHOST_DATA_COLLECTIONS,
  SCAN_MODE_CONFIG,
} from "@/config/ghost-data";
import {
  buildFindingFromEvaluation,
  evaluateDocumentRelationship,
  type RelationshipEvaluationContext,
} from "./relationship.service";
import type {
  GhostDataCategory,
  GhostDataFinding,
  ScanJobRecord,
  ScanMode,
} from "@/types/ghost-data";
import type { SessionUser } from "@/types/auth";

function emptyCategoryCounts(): Record<GhostDataCategory, number> {
  return {
    confirmed_orphan: 0,
    broken_reference: 0,
    potential_orphan: 0,
    duplicate_candidate: 0,
    unused_storage: 0,
    incomplete_record: 0,
    expired_temporary: 0,
    historical_record: 0,
    valid_active: 0,
    unknown: 0,
  };
}

export async function listRecentScans(limitCount = 20): Promise<ScanJobRecord[]> {
  const db = getAdminFirestore();
  const snap = await db
    .collection(GHOST_DATA_COLLECTIONS.SCANS)
    .orderBy("startedAt", "desc")
    .limit(limitCount)
    .get();

  return snap.docs.map((d) => d.data() as ScanJobRecord);
}

export async function getLatestCompletedScan(): Promise<ScanJobRecord | null> {
  const db = getAdminFirestore();
  const snap = await db
    .collection(GHOST_DATA_COLLECTIONS.SCANS)
    .where("status", "==", "completed")
    .orderBy("completedAt", "desc")
    .limit(1)
    .get();

  if (snap.empty || !snap.docs[0]) return null;
  return snap.docs[0].data() as ScanJobRecord;
}

export async function listFindings(params: {
  category?: GhostDataCategory;
  status?: GhostDataFinding["status"];
  instituteId?: string;
  scanId?: string;
  limitCount?: number;
}): Promise<GhostDataFinding[]> {
  const db = getAdminFirestore();
  let query: FirebaseFirestore.Query = db.collection(GHOST_DATA_COLLECTIONS.FINDINGS);

  if (params.category) {
    query = query.where("category", "==", params.category);
  }
  if (params.status) {
    query = query.where("status", "==", params.status);
  }
  if (params.instituteId) {
    query = query.where("relatedInstituteId", "==", params.instituteId);
  }
  if (params.scanId) {
    query = query.where("scanId", "==", params.scanId);
  }

  const hasFilter = Boolean(
    params.category || params.status || params.instituteId || params.scanId
  );
  const snap = hasFilter
    ? await query.limit(params.limitCount ?? 200).get()
    : await query
        .orderBy("detectedAt", "desc")
        .limit(params.limitCount ?? 100)
        .get();

  return snap.docs
    .map((d) => d.data() as GhostDataFinding)
    .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
}

export async function cancelScanJob(scanId: string): Promise<void> {
  const db = getAdminFirestore();
  await db.collection(GHOST_DATA_COLLECTIONS.SCANS).doc(scanId).update({
    status: "cancelled",
    completedAt: new Date().toISOString(),
  });
}

/**
 * Runs a real, paginated, budget-aware Firebase integrity scan.
 * Persists the ScanJobRecord and all non-valid findings to Firestore.
 */
export async function executeGhostDataScan(params: {
  actor: SessionUser;
  mode: ScanMode;
  targetInstituteId?: string | null;
  targetUid?: string | null;
  budgetLimitReads?: number;
}): Promise<ScanJobRecord> {
  const db = getAdminFirestore();
  const auth = getAdminAuth();

  const scanId = generateId("GDS");
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const budgetLimitReads =
    params.budgetLimitReads ?? SCAN_MODE_CONFIG[params.mode].defaultBudgetReads;

  const job: ScanJobRecord = {
    id: scanId,
    mode: params.mode,
    status: "running",
    targetInstituteId: params.targetInstituteId ?? null,
    targetUid: params.targetUid ?? null,
    startedAt,
    completedAt: null,
    durationMs: null,
    initiatedByUid: params.actor.uid,
    initiatedByEmail: params.actor.email ?? "unknown",
    totalResourcesScanned: 0,
    collectionsInspected: [],
    documentsInspected: 0,
    authAccountsChecked: 0,
    storageObjectsChecked: 0,
    findingsCountByCategory: emptyCategoryCounts(),
    scanErrors: [],
    incompleteSources: [],
    readOperationsCount: 0,
    writeOperationsCount: 0,
    budgetLimitReads,
    budgetExceeded: false,
    checkpoint: null,
    progressPercent: 0,
  };

  await db.collection(GHOST_DATA_COLLECTIONS.SCANS).doc(scanId).set(job);
  job.writeOperationsCount += 1;

  try {
    // Step 1: Build verified reference sets (institutes, users, auth)
    const existingInstituteIds = new Set<string>();
    const existingUserUids = new Set<string>();
    const existingAuthUids = new Set<string>();

    const instSnap = await db.collection("institutes").select().get();
    job.readOperationsCount += Math.max(1, instSnap.size);
    instSnap.docs.forEach((d) => existingInstituteIds.add(d.id));

    const userSnap = await db.collection("users").select().get();
    job.readOperationsCount += Math.max(1, userSnap.size);
    userSnap.docs.forEach((d) => existingUserUids.add(d.id));

    // Paginate Firebase Auth users
    let pageToken: string | undefined = undefined;
    do {
      const listResult = await auth.listUsers(1000, pageToken);
      for (const u of listResult.users) {
        existingAuthUids.add(u.uid);
        job.authAccountsChecked += 1;
      }
      pageToken = listResult.pageToken;
    } while (pageToken);

    const ctx: RelationshipEvaluationContext = {
      existingInstituteIds,
      existingUserUids,
      existingAuthUids,
      temporaryRetentionDays: DEFAULT_GHOST_DATA_SETTINGS.temporaryRecordRetentionDays,
    };

    // Determine which collections to scan based on mode
    const rulesToScan =
      params.mode === "quick"
        ? COLLECTION_RELATIONSHIP_RULES.filter((r) =>
            ["institutes", "users", "students"].includes(r.collection)
          )
        : params.mode === "auth_reconciliation"
          ? COLLECTION_RELATIONSHIP_RULES.filter((r) => r.collection === "users")
          : COLLECTION_RELATIONSHIP_RULES;

    const findingsToSave: GhostDataFinding[] = [];
    const PAGE_SIZE = 200;

    for (let i = 0; i < rulesToScan.length; i++) {
      const rule = rulesToScan[i];
      if (!rule) continue;

      if (job.readOperationsCount >= job.budgetLimitReads) {
        job.budgetExceeded = true;
        job.incompleteSources.push(rule.collection);
        continue;
      }

      job.collectionsInspected.push(rule.collection);

      let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
      let hasMore = true;

      while (hasMore) {
        if (job.readOperationsCount >= job.budgetLimitReads) {
          job.budgetExceeded = true;
          job.incompleteSources.push(rule.collection);
          break;
        }

        let q: FirebaseFirestore.Query = db.collection(rule.collection).limit(PAGE_SIZE);
        if (params.targetInstituteId && rule.instituteIdField) {
          q = q.where(rule.instituteIdField, "==", params.targetInstituteId);
        }
        if (params.targetUid && rule.userUidField) {
          q = q.where(rule.userUidField, "==", params.targetUid);
        }
        if (lastDoc) {
          q = q.startAfter(lastDoc);
        }

        const pageSnap = await q.get();
        job.readOperationsCount += Math.max(1, pageSnap.size);

        if (pageSnap.empty) {
          hasMore = false;
          break;
        }

        for (const docSnap of pageSnap.docs) {
          job.documentsInspected += 1;
          job.totalResourcesScanned += 1;

          const data = docSnap.data() as Record<string, unknown>;
          const evaluation = evaluateDocumentRelationship(
            rule.collection,
            docSnap.id,
            data,
            ctx
          );
          job.findingsCountByCategory[evaluation.category] += 1;

          if (evaluation.category !== "valid_active") {
            const relatedInstituteId = rule.instituteIdField
              ? ((data[rule.instituteIdField] as string | undefined) ?? null)
              : rule.collection === "institutes"
                ? docSnap.id
                : null;
            const relatedUid = rule.userUidField
              ? ((data[rule.userUidField] as string | undefined) ?? null)
              : null;

            findingsToSave.push(
              buildFindingFromEvaluation({
                scanId,
                resourceType: "firestore_document",
                resourcePath: `${rule.collection}/${docSnap.id}`,
                collectionName: rule.collection,
                documentId: docSnap.id,
                relatedInstituteId,
                relatedUid,
                evaluation,
              })
            );
          }
        }

        lastDoc = pageSnap.docs[pageSnap.docs.length - 1] ?? null;
        if (pageSnap.size < PAGE_SIZE) {
          hasMore = false;
        }
      }

      job.progressPercent = Math.round(((i + 1) / rulesToScan.length) * 100);
    }

    // Save findings in batches of 400
    for (let i = 0; i < findingsToSave.length; i += 400) {
      const batch = db.batch();
      const chunk = findingsToSave.slice(i, i + 400);
      for (const finding of chunk) {
        batch.set(
          db.collection(GHOST_DATA_COLLECTIONS.FINDINGS).doc(finding.id),
          finding
        );
      }
      await batch.commit();
      job.writeOperationsCount += chunk.length;
    }

    job.status = "completed";
    job.completedAt = new Date().toISOString();
    job.durationMs = Date.now() - startMs;
    job.progressPercent = 100;

    await db.collection(GHOST_DATA_COLLECTIONS.SCANS).doc(scanId).set(job);
    return job;
  } catch (error) {
    job.status = "failed";
    job.completedAt = new Date().toISOString();
    job.durationMs = Date.now() - startMs;
    job.scanErrors.push(error instanceof Error ? error.message : "Unknown scan error");
    await db.collection(GHOST_DATA_COLLECTIONS.SCANS).doc(scanId).set(job);
    return job;
  }
}
