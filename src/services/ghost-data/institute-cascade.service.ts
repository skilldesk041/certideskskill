import "server-only";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import { GHOST_DATA_COLLECTIONS } from "@/config/ghost-data";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "@/services/audit.service";
import type { SessionUser } from "@/types/auth";

/**
 * All Firestore collections that hold institute-owned records.
 * `audit_logs` is intentionally EXCLUDED so Super Admin audit trails are never erased.
 */
export const INSTITUTE_CASCADE_COLLECTIONS = [
  "students",
  "users",
  "login_mappings",
  "courses",
  "batches",
  "attendance_records",
  "examinations",
  "onlineExams",
  "examAttempts",
  "examResults",
  "questionBank",
  "marksheets",
  "certificates",
  "inquiries",
  "notifications",
  "communication_logs",
  "study_materials",
  "studyMaterials",
  "feeStructures",
  "feeReceipts",
  "feeRefunds",
  "fee_payments",
  "feePayments",
  "student_fee_plans",
  "studentFeePlans",
  "instituteCategories",
  "instituteAccounts",
  "instituteLedgerEntries",
  "wallet_transactions",
  "payment_orders",
  "billingInvoices",
  "subscriptions",
  "admissionOperations",
  "securitySessions",
  "securityLoginEvents",
  "studentStatusHistory",
] as const;

export interface InstituteDeletionImpactPreview {
  instituteId: string;
  instituteName: string;
  instituteCode: string;
  countsByCollection: Record<string, number>;
  summary: {
    students: number;
    staffAndUsers: number;
    courses: number;
    batches: number;
    attendance: number;
    examinations: number;
    marksheets: number;
    certificates: number;
    financialAndTransactions: number;
    otherRecords: number;
    totalRecords: number;
  };
  preservedSharedOrSuperAdminUids: string[];
  exclusiveAuthUidsToDelete: string[];
  generatedAt: string;
}

export interface InstituteCascadeDeletionResult {
  operationId: string;
  instituteId: string;
  instituteName: string;
  status: "COMPLETED" | "PARTIAL_FAILURE";
  deletedByCollection: Record<string, number>;
  totalDeletedRecords: number;
  deletedAuthUids: string[];
  preservedAuthUids: string[];
  failedItems: { target: string; error: string }[];
  completedAt: string;
}

async function resolveAuthAccountDisposition(
  instituteId: string,
  instituteUserDocs: { id: string; data: Record<string, unknown> }[]
): Promise<{
  exclusiveAuthUidsToDelete: string[];
  preservedSharedOrSuperAdminUids: string[];
}> {
  const db = getAdminFirestore();
  const exclusiveAuthUidsToDelete: string[] = [];
  const preservedSharedOrSuperAdminUids: string[] = [];

  for (const doc of instituteUserDocs) {
    const uid = (doc.data.uid as string | undefined) ?? doc.id;
    const role = doc.data.role as string | undefined;
    const email = (doc.data.email as string | undefined)?.trim().toLowerCase();

    if (role === "super_admin") {
      preservedSharedOrSuperAdminUids.push(uid);
      continue;
    }

    let hasOtherInstituteLink = false;
    if (email) {
      const sameEmailSnap = await db
        .collection("users")
        .where("email", "==", email)
        .limit(10)
        .get();
      for (const other of sameEmailSnap.docs) {
        const otherData = other.data() as {
          instituteId?: string | null;
          role?: string;
        };
        if (
          otherData.role === "super_admin" ||
          (otherData.instituteId && otherData.instituteId !== instituteId)
        ) {
          hasOtherInstituteLink = true;
          break;
        }
      }
    }

    if (hasOtherInstituteLink) {
      preservedSharedOrSuperAdminUids.push(uid);
    } else {
      exclusiveAuthUidsToDelete.push(uid);
    }
  }

  return { exclusiveAuthUidsToDelete, preservedSharedOrSuperAdminUids };
}

/**
 * Generates a read-only impact preview before deleting an institute.
 * Makes zero database writes or deletions.
 */
export async function getInstituteDeletionImpactPreview(
  instituteId: string
): Promise<InstituteDeletionImpactPreview> {
  const db = getAdminFirestore();
  const instSnap = await db.collection("institutes").doc(instituteId).get();
  if (!instSnap.exists) {
    throw new Error(`Institute '${instituteId}' not found.`);
  }
  const instData = instSnap.data() as { name?: string; code?: string };

  const countsByCollection: Record<string, number> = {};
  const userDocs: { id: string; data: Record<string, unknown> }[] = [];

  for (const colName of INSTITUTE_CASCADE_COLLECTIONS) {
    const snap = await db
      .collection(colName)
      .where("instituteId", "==", instituteId)
      .get();
    countsByCollection[colName] = snap.size;
    if (colName === "users") {
      for (const d of snap.docs) {
        userDocs.push({ id: d.id, data: d.data() as Record<string, unknown> });
      }
    }
  }

  const { exclusiveAuthUidsToDelete, preservedSharedOrSuperAdminUids } =
    await resolveAuthAccountDisposition(instituteId, userDocs);

  const sumCols = (names: readonly string[]) =>
    names.reduce((acc, n) => acc + (countsByCollection[n] ?? 0), 0);

  const students = countsByCollection.students ?? 0;
  const staffAndUsers = countsByCollection.users ?? 0;
  const courses = countsByCollection.courses ?? 0;
  const batches = countsByCollection.batches ?? 0;
  const attendance = countsByCollection.attendance_records ?? 0;
  const examinations = sumCols([
    "examinations",
    "onlineExams",
    "examAttempts",
    "examResults",
    "questionBank",
  ]);
  const marksheets = countsByCollection.marksheets ?? 0;
  const certificates = countsByCollection.certificates ?? 0;
  const financialAndTransactions = sumCols([
    "feeStructures",
    "feeReceipts",
    "feeRefunds",
    "fee_payments",
    "feePayments",
    "student_fee_plans",
    "studentFeePlans",
    "instituteCategories",
    "instituteAccounts",
    "instituteLedgerEntries",
    "wallet_transactions",
    "payment_orders",
    "billingInvoices",
    "subscriptions",
    "admissionOperations",
  ]);
  const totalRecords = Object.values(countsByCollection).reduce((a, b) => a + b, 0) + 1;
  const accounted =
    students +
    staffAndUsers +
    courses +
    batches +
    attendance +
    examinations +
    marksheets +
    certificates +
    financialAndTransactions;

  return {
    instituteId,
    instituteName: instData.name ?? instituteId,
    instituteCode: instData.code ?? "",
    countsByCollection,
    summary: {
      students,
      staffAndUsers,
      courses,
      batches,
      attendance,
      examinations,
      marksheets,
      certificates,
      financialAndTransactions,
      otherRecords: Math.max(0, totalRecords - accounted),
      totalRecords,
    },
    preservedSharedOrSuperAdminUids,
    exclusiveAuthUidsToDelete,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Executes a safe, idempotent, audit-logged cascade deletion of an institute,
 * all exclusively owned records, nested subcollections, and exclusive Auth users,
 * while preserving Super Admin accounts, shared multi-institute accounts, and audit_logs.
 */
export async function executeInstituteCascadeDeletion(params: {
  actor: SessionUser;
  instituteId: string;
  confirmationName: string;
  idempotencyKey?: string | undefined;
}): Promise<InstituteCascadeDeletionResult> {
  if (params.actor.role !== "super_admin") {
    throw new Error("Only authorized Super Admins can delete an institute.");
  }

  const db = getAdminFirestore();
  const lifecycleRef = db
    .collection(GHOST_DATA_COLLECTIONS.INSTITUTE_LIFECYCLE)
    .doc(params.instituteId);
  const existingLifecycle = await lifecycleRef.get();
  if (
    existingLifecycle.exists &&
    existingLifecycle.data()?.stage === "COMPLETED" &&
    params.idempotencyKey &&
    existingLifecycle.data()?.idempotencyKey === params.idempotencyKey
  ) {
    return existingLifecycle.data()?.result as InstituteCascadeDeletionResult;
  }

  const instRef = db.collection("institutes").doc(params.instituteId);
  const instSnap = await instRef.get();
  if (!instSnap.exists) {
    throw new Error(`Institute '${params.instituteId}' not found.`);
  }
  const instData = instSnap.data() as { name?: string };
  const instituteName = (instData.name ?? "").trim();

  if (params.confirmationName.trim() !== instituteName) {
    throw new Error(
      `Confirmation name mismatch. Please type "${instituteName}" exactly to confirm deletion.`
    );
  }

  const operationId = generateId("INST_DEL");
  const startedAt = new Date().toISOString();

  await lifecycleRef.set({
    instituteId: params.instituteId,
    instituteName,
    stage: "DELETION_REQUESTED",
    operationId,
    idempotencyKey: params.idempotencyKey ?? operationId,
    initiatedByUid: params.actor.uid,
    startedAt,
  });

  await recordAuditLog({
    action: "INSTITUTE_DELETION_STARTED",
    actorUid: params.actor.uid,
    actorRole: params.actor.role,
    instituteId: params.instituteId,
    targetId: params.instituteId,
    metadata: { operationId, instituteName },
  });

  const deletedByCollection: Record<string, number> = {};
  const failedItems: { target: string; error: string }[] = [];
  let totalDeletedRecords = 0;

  // Resolve Auth users BEFORE deleting `users` docs
  const usersSnap = await db
    .collection("users")
    .where("instituteId", "==", params.instituteId)
    .get();
  const userDocs = usersSnap.docs.map((d) => ({
    id: d.id,
    data: d.data() as Record<string, unknown>,
  }));
  const { exclusiveAuthUidsToDelete, preservedSharedOrSuperAdminUids } =
    await resolveAuthAccountDisposition(params.instituteId, userDocs);

  // Delete institute-owned documents in chunks <= 450
  for (const colName of INSTITUTE_CASCADE_COLLECTIONS) {
    try {
      const snap = await db
        .collection(colName)
        .where("instituteId", "==", params.instituteId)
        .get();

      if (snap.empty) {
        deletedByCollection[colName] = 0;
        continue;
      }

      const docsToDelete =
        colName === "users"
          ? snap.docs.filter((d) => {
              const data = d.data() as { role?: string };
              return data.role !== "super_admin";
            })
          : snap.docs;

      const BATCH_LIMIT = 450;
      for (let i = 0; i < docsToDelete.length; i += BATCH_LIMIT) {
        const batch = db.batch();
        const chunk = docsToDelete.slice(i, i + BATCH_LIMIT);
        for (const doc of chunk) {
          batch.delete(doc.ref);
        }
        await batch.commit();
      }
      deletedByCollection[colName] = docsToDelete.length;
      totalDeletedRecords += docsToDelete.length;
    } catch (err) {
      failedItems.push({
        target: `collection:${colName}`,
        error: err instanceof Error ? err.message : "Collection delete failed",
      });
    }
  }

  // Delete exclusive Firebase Auth users and revoke tokens for preserved shared accounts
  const deletedAuthUids: string[] = [];
  const auth = getAdminAuth();
  for (const uid of exclusiveAuthUidsToDelete) {
    try {
      await auth.deleteUser(uid);
      deletedAuthUids.push(uid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Auth delete failed";
      if (!msg.includes("user-not-found")) {
        failedItems.push({ target: `auth:${uid}`, error: msg });
      }
    }
  }
  for (const uid of preservedSharedOrSuperAdminUids) {
    await auth.revokeRefreshTokens(uid).catch(() => undefined);
  }

  // Delete root institute document & all nested subcollections recursively
  try {
    await db.recursiveDelete(instRef);
    deletedByCollection.institutes = 1;
    totalDeletedRecords += 1;
  } catch (err) {
    failedItems.push({
      target: `institutes/${params.instituteId}`,
      error: err instanceof Error ? err.message : "Institute recursiveDelete failed",
    });
  }

  const status: InstituteCascadeDeletionResult["status"] =
    failedItems.length === 0 ? "COMPLETED" : "PARTIAL_FAILURE";
  const completedAt = new Date().toISOString();

  const result: InstituteCascadeDeletionResult = {
    operationId,
    instituteId: params.instituteId,
    instituteName,
    status,
    deletedByCollection,
    totalDeletedRecords,
    deletedAuthUids,
    preservedAuthUids: preservedSharedOrSuperAdminUids,
    failedItems,
    completedAt,
  };

  await lifecycleRef.set({
    instituteId: params.instituteId,
    instituteName,
    stage: status === "COMPLETED" ? "COMPLETED" : "QUARANTINED",
    operationId,
    idempotencyKey: params.idempotencyKey ?? operationId,
    initiatedByUid: params.actor.uid,
    startedAt,
    completedAt,
    result,
  });

  await recordAuditLog({
    action: status === "COMPLETED" ? "INSTITUTE_DELETED" : "INSTITUTE_DELETION_PARTIAL",
    actorUid: params.actor.uid,
    actorRole: params.actor.role,
    instituteId: params.instituteId,
    targetId: params.instituteId,
    metadata: {
      operationId,
      instituteName,
      totalDeletedRecords,
      deletedAuthCount: deletedAuthUids.length,
      preservedAuthCount: preservedSharedOrSuperAdminUids.length,
      failedCount: failedItems.length,
    },
  });

  return result;
}
