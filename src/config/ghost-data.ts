import type {
  CleanupEligibility,
  GhostDataCategory,
  InstituteDeletionStage,
  RiskLevel,
  ScanMode,
} from "@/types/ghost-data";

export const GHOST_DATA_THEME = {
  colors: {
    primary: "var(--color-primary, #2563eb)",
    background: "var(--color-background, #f8fafc)",
    surface: "var(--color-surface, #ffffff)",
    text: "var(--color-text, #0f172a)",
    muted: "var(--color-muted, #64748b)",
    success: "var(--color-success, #16a34a)",
    warning: "var(--color-warning, #d97706)",
    danger: "var(--color-danger, #dc2626)",
    border: "var(--color-border, #e2e8f0)",
  },
  spacing: {
    cardPadding: "1.25rem",
    sectionGap: "1.5rem",
    gridGap: "1rem",
  },
  radius: {
    card: "0.75rem",
    badge: "9999px",
    button: "0.5rem",
  },
} as const;

export const GHOST_DATA_LABELS = {
  sectionTitle: "Data Integrity & Cleanup",
  centerTitle: "Ghost Data Control Center",
  centerSubtitle:
    "Advanced Firebase data integrity, orphan detection, institute reconciliation, and secure quarantine system.",
  navItems: {
    overview: "Ghost Data Overview",
    scanner: "Deep Scanner",
    orphans: "Orphaned Records",
    authReconciliation: "User & Auth Reconciliation",
    instituteAudit: "Institute Data Audit",
    duplicates: "Duplicate Records",
    brokenReferences: "Broken References",
    storageCleanup: "Storage Cleanup",
    cleanupQueue: "Cleanup Queue",
    quarantine: "Quarantine & Recovery",
    scanHistory: "Scan History",
    auditLogs: "Cleanup Audit Logs",
    settings: "Data Integrity Settings",
  },
} as const;

export const GHOST_DATA_CATEGORIES: Record<
  GhostDataCategory,
  {
    label: string;
    description: string;
    defaultRisk: RiskLevel;
    defaultEligibility: CleanupEligibility;
    badgeTone: "danger" | "warning" | "info" | "success" | "neutral" | "protected";
  }
> = {
  confirmed_orphan: {
    label: "Confirmed Orphan",
    description: "Required parent or owner has been verified as permanently nonexistent.",
    defaultRisk: "high",
    defaultEligibility: "eligible",
    badgeTone: "danger",
  },
  broken_reference: {
    label: "Broken Reference",
    description: "Record references another record that cannot be found.",
    defaultRisk: "high",
    defaultEligibility: "requires_approval",
    badgeTone: "danger",
  },
  potential_orphan: {
    label: "Potential Orphan",
    description:
      "Record appears disconnected, but ownership cannot yet be conclusively established.",
    defaultRisk: "medium",
    defaultEligibility: "manual_review",
    badgeTone: "warning",
  },
  duplicate_candidate: {
    label: "Duplicate Candidate",
    description: "Multiple records appear to represent the same entity.",
    defaultRisk: "medium",
    defaultEligibility: "manual_review",
    badgeTone: "warning",
  },
  unused_storage: {
    label: "Unused Storage",
    description: "Storage file with no verified active database reference.",
    defaultRisk: "medium",
    defaultEligibility: "requires_approval",
    badgeTone: "info",
  },
  incomplete_record: {
    label: "Incomplete Record",
    description: "Required application fields or relationships are missing.",
    defaultRisk: "low",
    defaultEligibility: "manual_review",
    badgeTone: "warning",
  },
  expired_temporary: {
    label: "Expired Temporary Data",
    description: "Temporary records whose configured retention period has elapsed.",
    defaultRisk: "low",
    defaultEligibility: "eligible",
    badgeTone: "info",
  },
  historical_record: {
    label: "Historical Record",
    description: "Old data retained for compliance, verification, or financial audit.",
    defaultRisk: "protected",
    defaultEligibility: "protected",
    badgeTone: "protected",
  },
  valid_active: {
    label: "Valid Active Data",
    description: "Records that are correctly connected and active.",
    defaultRisk: "low",
    defaultEligibility: "protected",
    badgeTone: "success",
  },
  unknown: {
    label: "Unknown",
    description: "Insufficient evidence exists to classify this record.",
    defaultRisk: "medium",
    defaultEligibility: "manual_review",
    badgeTone: "neutral",
  },
};

export const SCAN_MODE_CONFIG: Record<
  ScanMode,
  { label: string; description: string; defaultBudgetReads: number }
> = {
  quick: {
    label: "Quick Scan",
    description:
      "Samples core collections (institutes, users, students) for fast health checks.",
    defaultBudgetReads: 2500,
  },
  full_database: {
    label: "Full Database Scan",
    description:
      "Inspects all configured Firestore collections, subcollections, and references.",
    defaultBudgetReads: 50000,
  },
  institute_specific: {
    label: "Institute-Specific Scan",
    description: "Audits all records and dependencies tied to a single institute ID.",
    defaultBudgetReads: 10000,
  },
  user_specific: {
    label: "User-Specific Scan",
    description: "Inspects Auth, profile, sessions, and ownership for a specific UID.",
    defaultBudgetReads: 2000,
  },
  auth_reconciliation: {
    label: "Authentication Reconciliation",
    description:
      "Reconciles Firebase Auth accounts against Firestore user profiles and institutes.",
    defaultBudgetReads: 15000,
  },
  storage_reference: {
    label: "Storage Reference Scan",
    description:
      "Checks Firebase Storage objects (if configured) against active database references.",
    defaultBudgetReads: 10000,
  },
  broken_relationship: {
    label: "Broken Relationship Scan",
    description: "Validates foreign keys, parent documents, and ownership chains.",
    defaultBudgetReads: 25000,
  },
  deep_integrity: {
    label: "Deep Integrity Scan",
    description:
      "Full Firestore + Auth + Storage + Duplicate + Subcollection integrity audit.",
    defaultBudgetReads: 100000,
  },
  scheduled: {
    label: "Scheduled Scan",
    description: "Automated background integrity scan.",
    defaultBudgetReads: 25000,
  },
};

export const INSTITUTE_DELETION_STAGES: InstituteDeletionStage[] = [
  "ACTIVE",
  "DELETION_REQUESTED",
  "IMPACT_ANALYSIS",
  "BACKUP_CREATED",
  "APPROVAL_PENDING",
  "QUARANTINED",
  "VERIFIED_CLEANUP",
  "COMPLETED",
];

export const DEFAULT_GHOST_DATA_SETTINGS = {
  scanBudgetMaxReads: 50000,
  quarantineRetentionDays: 30,
  temporaryRecordRetentionDays: 14,
  requireSecondSuperAdminForDelete: true,
  enableScheduledScans: false,
  scheduledScanCron: "0 2 * * 0",
  protectedCollections: [
    "audit_logs",
    "wallet_transactions",
    "payment_orders",
    "billingInvoices",
    "creditNotes",
    "feeReceipts",
    "feeRefunds",
    "instituteLedgerEntries",
  ],
};

export interface CollectionRelationshipRule {
  collection: string;
  isPlatformWide: boolean;
  instituteIdField?: string;
  userUidField?: string;
  parentCollection?: string;
  parentIdField?: string;
  requiredFields: string[];
  isHistoricalProtected: boolean;
  isTemporary?: boolean;
  timestampField?: string;
  subcollections?: string[];
}

/**
 * Relationship rules derived from the actual CertiDesk Firestore schema
 * in src/lib/firebase/firestore.ts.
 */
export const COLLECTION_RELATIONSHIP_RULES: CollectionRelationshipRule[] = [
  {
    collection: "institutes",
    isPlatformWide: false,
    userUidField: "ownerUid",
    requiredFields: ["name", "status"],
    isHistoricalProtected: false,
    timestampField: "createdAt",
    subcollections: [
      "courses",
      "batches",
      "exams",
      "certificates",
      "marksheets",
      "attendance",
    ],
  },
  {
    collection: "users",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    userUidField: "uid",
    requiredFields: ["email", "role"],
    isHistoricalProtected: false,
    timestampField: "createdAt",
  },
  {
    collection: "students",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    userUidField: "uid",
    requiredFields: ["instituteId", "name"],
    isHistoricalProtected: false,
    timestampField: "createdAt",
  },
  {
    collection: "login_mappings",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    userUidField: "uid",
    requiredFields: ["uid"],
    isHistoricalProtected: false,
  },
  {
    collection: "wallet_transactions",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    requiredFields: ["instituteId", "amount"],
    isHistoricalProtected: true,
    timestampField: "createdAt",
  },
  {
    collection: "payment_orders",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    requiredFields: ["instituteId", "amount"],
    isHistoricalProtected: true,
    timestampField: "createdAt",
  },
  {
    collection: "billingInvoices",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    requiredFields: ["instituteId"],
    isHistoricalProtected: true,
    timestampField: "createdAt",
  },
  {
    collection: "feeStructures",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    requiredFields: ["instituteId"],
    isHistoricalProtected: false,
  },
  {
    collection: "feeReceipts",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    requiredFields: ["instituteId"],
    isHistoricalProtected: true,
    timestampField: "createdAt",
  },
  {
    collection: "feeRefunds",
    isPlatformWide: false,
    instituteIdField: "instituteId",
    requiredFields: ["instituteId"],
    isHistoricalProtected: true,
    timestampField: "createdAt",
  },
  {
    collection: "securitySessions",
    isPlatformWide: true,
    userUidField: "userId",
    requiredFields: ["userId", "status"],
    isHistoricalProtected: false,
    isTemporary: true,
    timestampField: "createdAt",
  },
  {
    collection: "securityLoginEvents",
    isPlatformWide: true,
    userUidField: "userId",
    requiredFields: ["userId"],
    isHistoricalProtected: true,
    timestampField: "createdAt",
  },
  {
    collection: "audit_logs",
    isPlatformWide: true,
    requiredFields: ["action"],
    isHistoricalProtected: true,
    timestampField: "createdAt",
  },
  {
    collection: "recharge_plans",
    isPlatformWide: true,
    requiredFields: ["name"],
    isHistoricalProtected: false,
  },
  {
    collection: "planVersions",
    isPlatformWide: true,
    requiredFields: [],
    isHistoricalProtected: true,
  },
  {
    collection: "pricingRules",
    isPlatformWide: true,
    requiredFields: [],
    isHistoricalProtected: false,
  },
];

export const GHOST_DATA_COLLECTIONS = {
  SCANS: "ghostDataScans",
  FINDINGS: "ghostDataFindings",
  QUARANTINE: "ghostDataQuarantine",
  APPROVALS: "ghostDataApprovals",
  SETTINGS: "ghostDataSettings",
  INSTITUTE_LIFECYCLE: "ghostDataInstituteLifecycle",
} as const;
