export type GhostDataCategory =
  | "confirmed_orphan"
  | "broken_reference"
  | "potential_orphan"
  | "duplicate_candidate"
  | "unused_storage"
  | "incomplete_record"
  | "expired_temporary"
  | "historical_record"
  | "valid_active"
  | "unknown";

export type RelationshipStatus =
  "valid" | "missing" | "broken" | "unverified" | "independent";

export type ConfidenceLevel = "high" | "medium" | "low";
export type RiskLevel = "critical" | "high" | "medium" | "low" | "protected";
export type CleanupEligibility =
  "eligible" | "requires_approval" | "protected" | "manual_review";

export type ResourceType =
  | "firestore_document"
  | "firestore_subcollection_document"
  | "firebase_auth_user"
  | "storage_object";

export type ScanMode =
  | "quick"
  | "full_database"
  | "institute_specific"
  | "user_specific"
  | "auth_reconciliation"
  | "storage_reference"
  | "broken_relationship"
  | "deep_integrity"
  | "scheduled";

export type ScanStatus =
  "queued" | "running" | "paused" | "completed" | "failed" | "cancelled";

export type InstituteDeletionStage =
  | "ACTIVE"
  | "DELETION_REQUESTED"
  | "IMPACT_ANALYSIS"
  | "BACKUP_CREATED"
  | "APPROVAL_PENDING"
  | "QUARANTINED"
  | "VERIFIED_CLEANUP"
  | "COMPLETED";

export interface GhostDataFinding {
  id: string;
  scanId: string;
  category: GhostDataCategory;
  resourceType: ResourceType;
  resourcePath: string;
  collectionName: string;
  documentId: string;
  relatedInstituteId: string | null;
  relatedUid: string | null;
  detectionReason: string;
  evidence: string[];
  detectedAt: string;
  confidence: ConfidenceLevel;
  riskLevel: RiskLevel;
  suggestedAction: string;
  cleanupEligibility: CleanupEligibility;
  dependencyCount: number;
  relationshipStatus: RelationshipStatus;
  status:
    | "open"
    | "queued"
    | "quarantined"
    | "restored"
    | "deleted"
    | "ignored"
    | "marked_valid";
  metadata?: Record<string, unknown>;
}

export interface ScanCheckpoint {
  collectionIndex: number;
  lastDocId: string | null;
  authPageToken: string | null;
  processedCount: number;
  updatedAt: string;
}

export interface ScanJobRecord {
  id: string;
  mode: ScanMode;
  status: ScanStatus;
  targetInstituteId: string | null;
  targetUid: string | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  initiatedByUid: string;
  initiatedByEmail: string;
  totalResourcesScanned: number;
  collectionsInspected: string[];
  documentsInspected: number;
  authAccountsChecked: number;
  storageObjectsChecked: number;
  findingsCountByCategory: Record<GhostDataCategory, number>;
  scanErrors: string[];
  incompleteSources: string[];
  readOperationsCount: number;
  writeOperationsCount: number;
  budgetLimitReads: number;
  budgetExceeded: boolean;
  checkpoint: ScanCheckpoint | null;
  progressPercent: number;
}

export interface QuarantineRecord {
  id: string;
  findingId: string;
  scanId: string;
  resourceType: ResourceType;
  originalPath: string;
  collectionName: string;
  documentId: string;
  originalData: Record<string, unknown> | null;
  subcollectionsBackup: Record<
    string,
    Array<{ id: string; data: Record<string, unknown> }>
  >;
  relationshipMetadata: {
    relatedInstituteId: string | null;
    relatedUid: string | null;
    dependencyCount: number;
    category: GhostDataCategory;
  };
  cleanupReason: string;
  operatorUid: string;
  operatorEmail: string;
  approvalId: string | null;
  approvedByUid: string | null;
  quarantinedAt: string;
  expiresAt: string;
  recoveryStatus: "quarantined" | "restored" | "permanently_deleted" | "restore_failed";
  restoreError?: string | null;
  restoredAt?: string | null;
  restoredByUid?: string | null;
}

export interface CleanupApprovalRequest {
  id: string;
  idempotencyKey: string;
  findingIds: string[];
  action: "quarantine" | "permanent_delete" | "restore";
  status: "pending" | "approved" | "rejected" | "executed" | "expired";
  requestedByUid: string;
  requestedByEmail: string;
  requestedAt: string;
  expiresAt: string;
  secondApproverUid: string | null;
  secondApproverEmail: string | null;
  approvedAt: string | null;
  impactSummary: {
    documentsAffected: number;
    storageObjectsAffected: number;
    relatedInstitutes: string[];
    relatedUids: string[];
    protectedDependenciesCount: number;
  };
  executionResult?: {
    succeeded: number;
    failed: number;
    errors: string[];
    executedAt: string;
  };
}

export interface AuthReconciliationItem {
  uid: string;
  email: string | null;
  role: string | null;
  instituteId: string | null;
  instituteExists: boolean | null;
  authExists: boolean;
  profileExists: boolean;
  disabled: boolean;
  emailVerified: boolean;
  lastSignInTime: string | null;
  creationTime: string | null;
  accountStatus:
    | "valid"
    | "missing_profile"
    | "missing_auth"
    | "invalid_institute"
    | "disabled_with_access"
    | "potential_orphan";
  recommendedAction: string;
  isProtectedSuperAdmin: boolean;
}

export interface AuthReconciliationSummary {
  totalAuthAccounts: number;
  totalFirestoreProfiles: number;
  instituteAdmins: number;
  staff: number;
  students: number;
  superAdmins: number;
  missingAuthProfiles: number;
  missingFirestoreProfiles: number;
  invalidInstituteMappings: number;
  unverifiedAccounts: number;
  disabledAccounts: number;
  potentialOrphanAccounts: number;
  items: AuthReconciliationItem[];
  generatedAt: string;
}

export interface InstituteReconciliationReport {
  instituteId: string;
  instituteName: string | null;
  instituteExists: boolean;
  lifecycleStage: InstituteDeletionStage;
  ownerUid: string | null;
  ownerExists: boolean;
  dependencies: {
    collection: string;
    count: number;
    protectedCount: number;
    sampleIds: string[];
  }[];
  totalDependentRecords: number;
  protectedRecordsCount: number;
  sharedOwnershipUids: string[];
  statusMessage: string;
  generatedAt: string;
}

export interface GhostDataSettings {
  scanBudgetMaxReads: number;
  quarantineRetentionDays: number;
  temporaryRecordRetentionDays: number;
  requireSecondSuperAdminForDelete: boolean;
  enableScheduledScans: boolean;
  scheduledScanCron: string;
  protectedCollections: string[];
  updatedAt: string;
  updatedByUid: string;
}
