import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  COLLECTION_RELATIONSHIP_RULES,
  GHOST_DATA_COLLECTIONS,
} from "@/config/ghost-data";
import type {
  InstituteDeletionStage,
  InstituteReconciliationReport,
} from "@/types/ghost-data";

export async function getInstituteReconciliationReport(
  instituteId: string
): Promise<InstituteReconciliationReport> {
  const db = getAdminFirestore();
  const instDoc = await db.collection("institutes").doc(instituteId).get();
  const instData = instDoc.exists ? (instDoc.data() as Record<string, unknown>) : null;

  const lifecycleDoc = await db
    .collection(GHOST_DATA_COLLECTIONS.INSTITUTE_LIFECYCLE)
    .doc(instituteId)
    .get();
  const lifecycleStage: InstituteDeletionStage = lifecycleDoc.exists
    ? ((lifecycleDoc.data()?.stage as InstituteDeletionStage) ?? "ACTIVE")
    : instDoc.exists
      ? "ACTIVE"
      : "COMPLETED";

  const ownerUid = (instData?.ownerUid as string | undefined) ?? null;
  let ownerExists = false;
  if (ownerUid) {
    const ownerDoc = await db.collection("users").doc(ownerUid).get();
    ownerExists = ownerDoc.exists;
  }

  const dependencies: InstituteReconciliationReport["dependencies"] = [];
  let totalDependentRecords = 0;
  let protectedRecordsCount = 0;
  const sharedOwnershipUids = new Set<string>();

  const instituteScopedRules = COLLECTION_RELATIONSHIP_RULES.filter(
    (r) => !r.isPlatformWide && r.instituteIdField && r.collection !== "institutes"
  );

  for (const rule of instituteScopedRules) {
    const snap = await db
      .collection(rule.collection)
      .where(rule.instituteIdField!, "==", instituteId)
      .limit(500)
      .get();

    if (!snap.empty) {
      const count = snap.size;
      const protectedCount = rule.isHistoricalProtected ? count : 0;
      totalDependentRecords += count;
      protectedRecordsCount += protectedCount;

      dependencies.push({
        collection: rule.collection,
        count,
        protectedCount,
        sampleIds: snap.docs.slice(0, 5).map((d) => d.id),
      });
    }
  }

  let statusMessage = "Institute is active and all dependencies are accounted for.";
  if (!instDoc.exists && totalDependentRecords > 0) {
    statusMessage = `Institute document is missing, but ${totalDependentRecords} dependent records remain (${protectedRecordsCount} protected).`;
  } else if (instDoc.exists && lifecycleStage !== "ACTIVE") {
    statusMessage = `Institute still exists in Firestore under lifecycle stage ${lifecycleStage}.`;
  }

  return {
    instituteId,
    instituteName: (instData?.name as string | undefined) ?? null,
    instituteExists: instDoc.exists,
    lifecycleStage,
    ownerUid,
    ownerExists,
    dependencies,
    totalDependentRecords,
    protectedRecordsCount,
    sharedOwnershipUids: Array.from(sharedOwnershipUids),
    statusMessage,
    generatedAt: new Date().toISOString(),
  };
}
