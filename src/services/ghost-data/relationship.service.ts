import "server-only";
import {
  COLLECTION_RELATIONSHIP_RULES,
  GHOST_DATA_CATEGORIES,
  type CollectionRelationshipRule,
} from "@/config/ghost-data";
import type {
  GhostDataCategory,
  GhostDataFinding,
  RelationshipStatus,
  ResourceType,
} from "@/types/ghost-data";
import { generateId } from "@/lib/utils/ids";

export interface RelationshipEvaluationContext {
  existingInstituteIds: Set<string>;
  existingUserUids: Set<string>;
  existingAuthUids: Set<string>;
  temporaryRetentionDays: number;
}

export interface EvaluatedDocumentResult {
  category: GhostDataCategory;
  relationshipStatus: RelationshipStatus;
  detectionReason: string;
  evidence: string[];
  confidence: "high" | "medium" | "low";
  suggestedAction: string;
}

export function getRuleForCollection(
  collectionName: string
): CollectionRelationshipRule | undefined {
  return COLLECTION_RELATIONSHIP_RULES.find((r) => r.collection === collectionName);
}

/**
 * Evaluates a single Firestore document against the actual CertiDesk schema rules
 * and verified existence sets (institutes, users, auth).
 */
export function evaluateDocumentRelationship(
  collectionName: string,
  docId: string,
  data: Record<string, unknown>,
  ctx: RelationshipEvaluationContext
): EvaluatedDocumentResult {
  const rule = getRuleForCollection(collectionName);
  const evidence: string[] = [];

  if (!rule) {
    return {
      category: "unknown",
      relationshipStatus: "unverified",
      detectionReason: `Collection '${collectionName}' has no configured relationship rule.`,
      evidence: [`Document ${collectionName}/${docId} inspected without schema rule.`],
      confidence: "low",
      suggestedAction: "Review collection schema and add relationship rule if needed.",
    };
  }

  // 1. Historical / Compliance protection check
  if (rule.isHistoricalProtected) {
    const instId = rule.instituteIdField
      ? (data[rule.instituteIdField] as string | undefined)
      : undefined;
    if (instId && !ctx.existingInstituteIds.has(instId)) {
      evidence.push(
        `Referenced institute '${instId}' no longer exists, but record is historically protected.`
      );
      return {
        category: "historical_record",
        relationshipStatus: "broken",
        detectionReason:
          "Historical/financial record whose parent institute was deleted; protected for compliance.",
        evidence,
        confidence: "high",
        suggestedAction: "Retain for audit & compliance; do not delete.",
      };
    }
    return {
      category: "valid_active",
      relationshipStatus: rule.isPlatformWide ? "independent" : "valid",
      detectionReason: "Protected historical record.",
      evidence: ["Record belongs to a protected historical collection."],
      confidence: "high",
      suggestedAction: "No action required.",
    };
  }

  // 2. Temporary / Session expiration check
  if (rule.isTemporary && rule.timestampField) {
    const rawTs = data[rule.timestampField];
    const tsMs = typeof rawTs === "string" ? Date.parse(rawTs) : NaN;
    if (!Number.isNaN(tsMs)) {
      const ageDays = (Date.now() - tsMs) / (1000 * 60 * 60 * 24);
      if (ageDays > ctx.temporaryRetentionDays) {
        evidence.push(
          `Record age is ${Math.floor(ageDays)} days (retention: ${ctx.temporaryRetentionDays} days).`
        );
        return {
          category: "expired_temporary",
          relationshipStatus: "independent",
          detectionReason:
            "Temporary/session record exceeded configured retention period.",
          evidence,
          confidence: "high",
          suggestedAction: "Eligible for quarantine and cleanup.",
        };
      }
    }
  }

  // 3. Required fields completeness check
  const missingFields = rule.requiredFields.filter((f) => {
    const val = data[f];
    return val === undefined || val === null || val === "";
  });

  if (missingFields.length > 0) {
    evidence.push(`Missing required fields: ${missingFields.join(", ")}`);
    return {
      category: "incomplete_record",
      relationshipStatus: "missing",
      detectionReason: `Document is missing required schema fields (${missingFields.join(", ")}).`,
      evidence,
      confidence: "medium",
      suggestedAction: "Inspect record and repair missing fields or quarantine.",
    };
  }

  // 4. Institute ownership check (only for non-platform-wide collections)
  if (!rule.isPlatformWide && rule.instituteIdField) {
    const instId = data[rule.instituteIdField] as string | undefined;
    // Super admins legitimately have no instituteId
    const role = data.role as string | undefined;
    if (collectionName === "users" && role === "super_admin") {
      return {
        category: "valid_active",
        relationshipStatus: "independent",
        detectionReason: "Platform-level Super Admin account.",
        evidence: ["Role is super_admin; instituteId is not required."],
        confidence: "high",
        suggestedAction: "No action required.",
      };
    }

    if (!instId) {
      evidence.push(
        `Missing '${rule.instituteIdField}' on non-platform-wide collection '${collectionName}'.`
      );
      return {
        category: "potential_orphan",
        relationshipStatus: "missing",
        detectionReason: "Document lacks an instituteId reference.",
        evidence,
        confidence: "medium",
        suggestedAction: "Manual review required to determine ownership.",
      };
    }

    if (!ctx.existingInstituteIds.has(instId)) {
      evidence.push(
        `Referenced institute '${instId}' does not exist in 'institutes' collection.`
      );
      return {
        category: "confirmed_orphan",
        relationshipStatus: "broken",
        detectionReason: `Parent institute '${instId}' is permanently nonexistent.`,
        evidence,
        confidence: "high",
        suggestedAction: "Quarantine and verify dependencies before cleanup.",
      };
    }
  }

  // 5. User UID reference check
  if (rule.userUidField) {
    const uid = data[rule.userUidField] as string | undefined;
    if (uid && !ctx.existingAuthUids.has(uid) && !ctx.existingUserUids.has(uid)) {
      evidence.push(
        `Referenced UID '${uid}' not found in Firebase Auth or 'users' collection.`
      );
      return {
        category: "broken_reference",
        relationshipStatus: "broken",
        detectionReason: `Referenced user UID '${uid}' does not exist.`,
        evidence,
        confidence: "high",
        suggestedAction: "Inspect broken user reference and repair or quarantine.",
      };
    }
  }

  return {
    category: "valid_active",
    relationshipStatus: rule.isPlatformWide ? "independent" : "valid",
    detectionReason: "All configured relationships and required fields are valid.",
    evidence: ["Verified against active institutes and user records."],
    confidence: "high",
    suggestedAction: "No action required.",
  };
}

export function buildFindingFromEvaluation(params: {
  scanId: string;
  resourceType: ResourceType;
  resourcePath: string;
  collectionName: string;
  documentId: string;
  relatedInstituteId: string | null;
  relatedUid: string | null;
  evaluation: EvaluatedDocumentResult;
  dependencyCount?: number;
  metadata?: Record<string, unknown>;
}): GhostDataFinding {
  const catConfig = GHOST_DATA_CATEGORIES[params.evaluation.category];
  return {
    id: generateId("GDF"),
    scanId: params.scanId,
    category: params.evaluation.category,
    resourceType: params.resourceType,
    resourcePath: params.resourcePath,
    collectionName: params.collectionName,
    documentId: params.documentId,
    relatedInstituteId: params.relatedInstituteId,
    relatedUid: params.relatedUid,
    detectionReason: params.evaluation.detectionReason,
    evidence: params.evaluation.evidence,
    detectedAt: new Date().toISOString(),
    confidence: params.evaluation.confidence,
    riskLevel: catConfig.defaultRisk,
    suggestedAction: params.evaluation.suggestedAction,
    cleanupEligibility: catConfig.defaultEligibility,
    dependencyCount: params.dependencyCount ?? 0,
    relationshipStatus: params.evaluation.relationshipStatus,
    status: "open",
    ...(params.metadata !== undefined ? { metadata: params.metadata } : {}),
  };
}
