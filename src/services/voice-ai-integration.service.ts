import "server-only";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  feeFollowUpsCollection,
  feePaymentPromisesCollection,
  studentsCollection,
} from "@/lib/firebase/firestore";
import {
  computeMonthlyDueBreakdown,
  type InstallmentStatus,
  type MonthlyInstallmentItem,
} from "@/lib/finance/monthly-dues";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "./audit.service";
import type { SessionUser } from "@/types/auth";
import type { FeePaymentRecord, StudentFeePlanRecord } from "@/types/academic";
import type { StudentRecord, StudentStatus, StudentType } from "@/types/domain";
import type { FeeRefundRecord } from "@/types/finance";

// New AI-specific tenant-scoped collections only (never duplicate students/fees/follow-ups).
export const VOICE_AI_COLLECTIONS = {
  CONSENT_RECORDS: "voiceAiConsentRecords",
  ACTION_PROPOSALS: "voiceAiActionProposals",
} as const;

export type ConsentStatus = "granted" | "missing" | "withdrawn" | "wrong_number";

export interface VoiceAiConsentRecord {
  id: string; // `${instituteId}_${studentId}`
  instituteId: string;
  studentId: string;
  authorizedAdultName: string | null;
  relationship: "parent" | "guardian" | "self_adult" | "sponsor" | "unknown";
  contactVerified: boolean;
  consentStatus: ConsentStatus;
  consentSource: string | null;
  consentTimestamp: string | null;
  allowedChannels: Array<"voice" | "whatsapp" | "sms" | "email">;
  optedOut: boolean;
  optedOutAt: string | null;
  wrongNumber: boolean;
  updatedByUid: string;
  updatedAt: string;
}

export type ActionProposalType =
  | "payment_promise"
  | "callback"
  | "fee_dispute"
  | "payment_verification"
  | "human_escalation"
  | "contact_correction";

export type ActionProposalStatus = "pending" | "approved" | "rejected";

export interface VoiceAiActionProposalRecord {
  id: string;
  instituteId: string;
  studentId: string;
  studentCode: string;
  conversationId: string | null;
  actionType: ActionProposalType;
  proposedValues: Record<string, unknown>;
  verifiedSnapshot: Record<string, unknown>;
  validationStatus: "valid" | "needs_review" | "invalid";
  reviewStatus: ActionProposalStatus;
  idempotencyKey: string | null;
  source: "ai_voice_proposal";
  createdAt: string;
  updatedAt: string;
  reviewedByUid: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  linkedFollowUpId: string | null;
  feeMutationApplied: false;
}

export interface MinimalStudentContext {
  studentId: string;
  studentCode: string;
  displayName: string;
  courseName: string;
  batchName: string;
  status: StudentStatus;
  studentType: StudentType;
  feeStartMonth: string | null;
  admissionDate: string | null;
  completionDate: string | null;
  hasAuthorizedAdultContact: boolean;
  feeFrozen: boolean;
  feePaused: boolean;
}

export interface AuthoritativeFeeSummary {
  authoritativeSource: "student_fee_plans";
  currency: "INR";
  hasFeePlan: boolean;
  totalCourseFeePaise: number;
  discountPaise: number;
  paidPaise: number;
  refundedPaise: number;
  remainingPaise: number;
  overduePaise: number;
  dueThisMonthPaise: number;
  upcomingPaise: number;
  overallStatus: InstallmentStatus | "NO_PLAN" | "DISPUTED";
  nextDueDate: string | null;
  feeStartMonth: string | null;
  latestPayment: {
    paymentId: string;
    amountPaise: number;
    paidAt: string;
    status: "completed" | "refunded" | "verification_required";
  } | null;
  installments: MonthlyInstallmentItem[];
}

export type EligibilityCategory =
  | "communication_eligible"
  | "consent_missing"
  | "opted_out"
  | "recipient_verification_required"
  | "payment_promise_pending"
  | "fee_dispute"
  | "human_review_required"
  | "status_excluded"
  | "no_overdue_balance";

export interface CommunicationEligibilityResult {
  studentId: string;
  eligible: boolean;
  category: EligibilityCategory;
  reasons: string[];
  recipientVerificationRequired: true;
  overduePaise: number;
  remainingPaise: number;
  studentStatus: StudentStatus;
}

// --- Bounded tenant-scoped in-memory cache with explicit invalidation ---

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 30_000;
const _summaryCache = new Map<string, CacheEntry<unknown>>();
let _readCount = 0;
let _writeCount = 0;

export function getIntegrationDbMetrics() {
  return { reads: _readCount, writes: _writeCount, cacheEntries: _summaryCache.size };
}

export function invalidateVoiceAiCache(instituteId?: string, studentId?: string): void {
  if (!instituteId) {
    _summaryCache.clear();
    return;
  }
  const prefix = studentId ? `${instituteId}:${studentId}:` : `${instituteId}:`;
  for (const key of _summaryCache.keys()) {
    if (key.startsWith(prefix)) {
      _summaryCache.delete(key);
    }
  }
}

// --- Pure deterministic helpers (exported for unit tests) ---

export function buildMinimalStudentContext(student: StudentRecord): MinimalStudentContext {
  return {
    studentId: student.id,
    studentCode: student.studentCode,
    displayName: student.fullName,
    courseName: student.courseName,
    batchName: student.batchName,
    status: student.status,
    studentType: student.studentType ?? "regular",
    feeStartMonth: student.feeStartMonth ?? null,
    admissionDate: student.admissionDate ?? null,
    completionDate: student.completionDate ?? null,
    hasAuthorizedAdultContact: Boolean(student.guardianPhone?.trim() && student.guardianName?.trim()),
    feeFrozen: Boolean(student.feeFrozen),
    feePaused: Boolean(student.feePaused),
  };
}

export function computeAuthoritativeFeeSummary(params: {
  plan: StudentFeePlanRecord | null;
  refunds?: FeeRefundRecord[];
  payments?: FeePaymentRecord[];
  hasActiveDispute?: boolean;
  nowDate?: Date;
}): AuthoritativeFeeSummary {
  const { plan, refunds = [], payments = [], hasActiveDispute = false, nowDate = new Date() } =
    params;

  if (!plan) {
    return {
      authoritativeSource: "student_fee_plans",
      currency: "INR",
      hasFeePlan: false,
      totalCourseFeePaise: 0,
      discountPaise: 0,
      paidPaise: 0,
      refundedPaise: 0,
      remainingPaise: 0,
      overduePaise: 0,
      dueThisMonthPaise: 0,
      upcomingPaise: 0,
      overallStatus: "NO_PLAN",
      nextDueDate: null,
      feeStartMonth: null,
      latestPayment: null,
      installments: [],
    };
  }

  const breakdown = computeMonthlyDueBreakdown(plan, nowDate);
  const refundedPaise = refunds.reduce(
    (sum, r) => sum + (typeof r.amountPaise === "number" ? Math.max(0, r.amountPaise) : 0),
    0
  );
  const sortedPayments = [...payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = sortedPayments[0];
  const remainingPaise = Math.max(0, plan.pendingPaise);
  const nextUnpaid = breakdown.installments.find((i) => i.pendingPaise > 0) ?? null;

  return {
    authoritativeSource: "student_fee_plans",
    currency: "INR",
    hasFeePlan: true,
    totalCourseFeePaise: plan.totalFeePaise,
    discountPaise: plan.discountPaise,
    paidPaise: plan.paidPaise,
    refundedPaise,
    remainingPaise,
    overduePaise: breakdown.overduePaise,
    dueThisMonthPaise: breakdown.dueThisMonthPaise,
    upcomingPaise: breakdown.upcomingPaise,
    overallStatus: hasActiveDispute ? "DISPUTED" : breakdown.overallStatus,
    nextDueDate: nextUnpaid?.dueDate ?? null,
    feeStartMonth: plan.feeStartMonth ?? null,
    latestPayment: latest
      ? {
          paymentId: latest.id,
          amountPaise: latest.amountPaise,
          paidAt: latest.createdAt,
          status: refundedPaise > 0 ? "refunded" : "completed",
        }
      : null,
    installments: breakdown.installments,
  };
}

const EXCLUDED_STUDENT_STATUSES = new Set<StudentStatus>([
  "dropped",
  "completed",
  "cancelled",
  "disabled",
  "deleted",
  "inactive",
  "suspended",
]);

export function evaluateCommunicationEligibility(params: {
  student: Pick<StudentRecord, "id" | "status" | "feeFrozen" | "feePaused" | "guardianPhone" | "guardianName">;
  feeSummary: Pick<AuthoritativeFeeSummary, "overduePaise" | "remainingPaise" | "overallStatus">;
  consent: Pick<VoiceAiConsentRecord, "consentStatus" | "optedOut" | "wrongNumber" | "contactVerified"> | null;
  hasActiveDispute?: boolean;
  hasPendingPromise?: boolean;
  hasPendingPaymentVerification?: boolean;
}): CommunicationEligibilityResult {
  const {
    student,
    feeSummary,
    consent,
    hasActiveDispute = false,
    hasPendingPromise = false,
    hasPendingPaymentVerification = false,
  } = params;
  const reasons: string[] = [];

  if (consent?.optedOut) {
    return {
      studentId: student.id,
      eligible: false,
      category: "opted_out",
      reasons: ["Recipient has opted out of automated reminders."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (consent?.wrongNumber) {
    return {
      studentId: student.id,
      eligible: false,
      category: "recipient_verification_required",
      reasons: ["Contact marked as wrong number; suppression active."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (hasActiveDispute || feeSummary.overallStatus === "DISPUTED") {
    return {
      studentId: student.id,
      eligible: false,
      category: "fee_dispute",
      reasons: ["Active fee dispute requires authorized human review."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (hasPendingPaymentVerification) {
    return {
      studentId: student.id,
      eligible: false,
      category: "human_review_required",
      reasons: ["Unresolved payment claim requires staff ledger verification."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (EXCLUDED_STUDENT_STATUSES.has(student.status) || student.feeFrozen || student.feePaused) {
    if (EXCLUDED_STUDENT_STATUSES.has(student.status)) {
      reasons.push(`Student status '${student.status}' is excluded from automated reminders.`);
    }
    if (student.feeFrozen || student.feePaused) {
      reasons.push("Student fee account is currently frozen or paused.");
    }
    return {
      studentId: student.id,
      eligible: false,
      category: "status_excluded",
      reasons,
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (!consent || consent.consentStatus !== "granted") {
    return {
      studentId: student.id,
      eligible: false,
      category: "consent_missing",
      reasons: ["Explicit communication consent is missing or withdrawn."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (!consent.contactVerified || !student.guardianPhone?.trim()) {
    return {
      studentId: student.id,
      eligible: false,
      category: "recipient_verification_required",
      reasons: ["Verified authorized adult fee payer contact is required."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (feeSummary.overduePaise <= 0 && feeSummary.remainingPaise <= 0) {
    return {
      studentId: student.id,
      eligible: false,
      category: "no_overdue_balance",
      reasons: ["No overdue or remaining balance found in authoritative ledger."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }
  if (hasPendingPromise) {
    return {
      studentId: student.id,
      eligible: false,
      category: "payment_promise_pending",
      reasons: ["An active payment promise is already pending follow-up."],
      recipientVerificationRequired: true,
      overduePaise: feeSummary.overduePaise,
      remainingPaise: feeSummary.remainingPaise,
      studentStatus: student.status,
    };
  }

  return {
    studentId: student.id,
    eligible: true,
    category: "communication_eligible",
    reasons: ["Authorized adult contact verified, consent granted, and overdue balance present."],
    recipientVerificationRequired: true,
    overduePaise: feeSummary.overduePaise,
    remainingPaise: feeSummary.remainingPaise,
    studentStatus: student.status,
  };
}

// --- Firestore collection accessors ---

function consentCol() {
  return getAdminFirestore().collection(
    VOICE_AI_COLLECTIONS.CONSENT_RECORDS
  ) as CollectionReference<VoiceAiConsentRecord>;
}

function proposalsCol() {
  return getAdminFirestore().collection(
    VOICE_AI_COLLECTIONS.ACTION_PROPOSALS
  ) as CollectionReference<VoiceAiActionProposalRecord>;
}

function feePlansCol() {
  return getAdminFirestore().collection(
    "student_fee_plans"
  ) as CollectionReference<StudentFeePlanRecord>;
}

function feePaymentsCol() {
  return getAdminFirestore().collection(
    "fee_payments"
  ) as CollectionReference<FeePaymentRecord>;
}

function feeRefundsCol() {
  return getAdminFirestore().collection(
    "feeRefunds"
  ) as CollectionReference<FeeRefundRecord>;
}

// --- Server-Side Authenticated Gateway Operations ---

export async function getVoiceAiStudentIntegrationBundle(
  actor: SessionUser,
  studentId: string
): Promise<{
  student: MinimalStudentContext;
  feeSummary: AuthoritativeFeeSummary;
  consent: VoiceAiConsentRecord | null;
  eligibility: CommunicationEligibilityResult;
}> {
  if (!hasStaffPermission(actor, "students:read") || !hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Requires students:read and fees:read permissions.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const cacheKey = `${institute.id}:${studentId}:bundle`;
  const cached = _summaryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as {
      student: MinimalStudentContext;
      feeSummary: AuthoritativeFeeSummary;
      consent: VoiceAiConsentRecord | null;
      eligibility: CommunicationEligibilityResult;
    };
  }

  const [studentDoc, plansSnap, paymentsSnap, refundsSnap, consentDoc, promisesSnap] =
    await Promise.all([
      studentsCollection().doc(studentId).get(),
      feePlansCol()
        .where("instituteId", "==", institute.id)
        .where("studentId", "==", studentId)
        .limit(1)
        .get(),
      feePaymentsCol()
        .where("instituteId", "==", institute.id)
        .where("studentId", "==", studentId)
        .limit(10)
        .get(),
      feeRefundsCol()
        .where("instituteId", "==", institute.id)
        .where("studentId", "==", studentId)
        .limit(10)
        .get(),
      consentCol().doc(`${institute.id}_${studentId}`).get(),
      feePaymentPromisesCollection()
        .where("instituteId", "==", institute.id)
        .where("studentId", "==", studentId)
        .limit(5)
        .get(),
    ]);
  _readCount += 6;

  const student = studentDoc.data();
  if (!student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found in authorized institute.");
  }

  const plan = plansSnap.docs[0]?.data() ?? null;
  const payments = paymentsSnap.docs.map((d) => d.data());
  const refunds = refundsSnap.docs.map((d) => d.data());
  const consent = consentDoc.exists ? (consentDoc.data() ?? null) : null;
  const hasPendingPromise = promisesSnap.docs.some((d) => {
    const status = d.data().status;
    return status === "active" || status === "due_today" || status === "partially_fulfilled";
  });

  const minimal = buildMinimalStudentContext(student);
  const feeSummary = computeAuthoritativeFeeSummary({ plan, refunds, payments });
  const eligibility = evaluateCommunicationEligibility({
    student,
    feeSummary,
    consent,
    hasPendingPromise,
  });

  const bundle = { student: minimal, feeSummary, consent, eligibility };
  _summaryCache.set(cacheKey, { value: bundle, expiresAt: Date.now() + CACHE_TTL_MS });
  return bundle;
}

export async function upsertVoiceAiConsentRecord(
  actor: SessionUser,
  studentId: string,
  input: {
    authorizedAdultName?: string | null;
    relationship?: VoiceAiConsentRecord["relationship"];
    contactVerified?: boolean;
    consentStatus: ConsentStatus;
    consentSource?: string | null;
    allowedChannels?: VoiceAiConsentRecord["allowedChannels"];
    optedOut?: boolean;
    wrongNumber?: boolean;
  }
): Promise<VoiceAiConsentRecord> {
  if (!hasStaffPermission(actor, "students:write")) {
    throw new AuthError(403, "FORBIDDEN", "Requires students:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const studentDoc = await studentsCollection().doc(studentId).get();
  _readCount += 1;
  const student = studentDoc.data();
  if (!student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found in authorized institute.");
  }

  const now = new Date().toISOString();
  const docId = `${institute.id}_${studentId}`;
  const optedOut = Boolean(input.optedOut || input.consentStatus === "withdrawn");
  const record: VoiceAiConsentRecord = {
    id: docId,
    instituteId: institute.id,
    studentId,
    authorizedAdultName: input.authorizedAdultName ?? student.guardianName ?? null,
    relationship: input.relationship ?? "guardian",
    contactVerified: Boolean(input.contactVerified),
    consentStatus: optedOut ? "withdrawn" : input.consentStatus,
    consentSource: input.consentSource ?? "manual_staff_entry",
    consentTimestamp: input.consentStatus === "granted" ? now : null,
    allowedChannels: input.allowedChannels ?? ["voice"],
    optedOut,
    optedOutAt: optedOut ? now : null,
    wrongNumber: Boolean(input.wrongNumber || input.consentStatus === "wrong_number"),
    updatedByUid: actor.uid,
    updatedAt: now,
  };

  await consentCol().doc(docId).set(record);
  _writeCount += 1;
  invalidateVoiceAiCache(institute.id, studentId);

  await recordAuditLog({
    action: "VOICE_AI_CONSENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: studentId,
    resourceType: "voice_ai_consent",
    result: "success",
  }).catch(() => undefined);

  return record;
}

export async function listVoiceAiActionProposals(
  actor: SessionUser,
  filters: { status?: ActionProposalStatus; limit?: number } = {}
): Promise<VoiceAiActionProposalRecord[]> {
  if (!hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Requires fees:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  let query = proposalsCol().where("instituteId", "==", institute.id);
  if (filters.status) {
    query = query.where("reviewStatus", "==", filters.status);
  }
  const snap = await query.limit(Math.min(100, filters.limit ?? 50)).get();
  _readCount += 1;
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createVoiceAiActionProposal(
  actor: SessionUser,
  input: {
    studentId: string;
    conversationId?: string | null;
    actionType: ActionProposalType;
    proposedValues: Record<string, unknown>;
    idempotencyKey?: string | null;
  }
): Promise<VoiceAiActionProposalRecord> {
  if (!hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Requires fees:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);

  // Idempotency check to prevent duplicate proposals
  if (input.idempotencyKey) {
    const existing = await proposalsCol()
      .where("instituteId", "==", institute.id)
      .where("idempotencyKey", "==", input.idempotencyKey)
      .limit(1)
      .get();
    _readCount += 1;
    if (!existing.empty && existing.docs[0]) {
      return existing.docs[0].data();
    }
  }

  const bundle = await getVoiceAiStudentIntegrationBundle(actor, input.studentId);
  const id = generateId("VAP");
  const now = new Date().toISOString();

  const proposal: VoiceAiActionProposalRecord = {
    id,
    instituteId: institute.id,
    studentId: bundle.student.studentId,
    studentCode: bundle.student.studentCode,
    conversationId: input.conversationId ?? null,
    actionType: input.actionType,
    proposedValues: input.proposedValues,
    verifiedSnapshot: {
      remainingPaise: bundle.feeSummary.remainingPaise,
      overduePaise: bundle.feeSummary.overduePaise,
      overallStatus: bundle.feeSummary.overallStatus,
    },
    validationStatus: "valid",
    reviewStatus: "pending",
    idempotencyKey: input.idempotencyKey ?? null,
    source: "ai_voice_proposal",
    createdAt: now,
    updatedAt: now,
    reviewedByUid: null,
    reviewedAt: null,
    reviewNote: null,
    linkedFollowUpId: null,
    feeMutationApplied: false,
  };

  await proposalsCol().doc(id).set(proposal);
  _writeCount += 1;
  return proposal;
}

export async function reviewVoiceAiActionProposal(
  actor: SessionUser,
  proposalId: string,
  decision: {
    status: "approved" | "rejected";
    reviewNote?: string;
  }
): Promise<VoiceAiActionProposalRecord> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Requires fees:write permission to review proposals.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const now = new Date().toISOString();

  const updated = await getAdminFirestore().runTransaction(async (tx) => {
    const ref = proposalsCol().doc(proposalId);
    const snap = await tx.get(ref);
    const proposal = snap.data();
    if (!proposal || proposal.instituteId !== institute.id) {
      throw new AuthError(404, "PROPOSAL_NOT_FOUND", "Action proposal not found.");
    }
    if (proposal.reviewStatus !== "pending") {
      throw new AuthError(
        409,
        "ALREADY_REVIEWED",
        `Proposal has already been ${proposal.reviewStatus}.`
      );
    }

    let linkedFollowUpId: string | null = null;
    // Approving a proposal NEVER mutates fee balances or creates payment transactions.
    if (decision.status === "approved" && proposal.actionType !== "payment_verification") {
      linkedFollowUpId = generateId("FFU");
      tx.set(feeFollowUpsCollection().doc(linkedFollowUpId), {
        id: linkedFollowUpId,
        instituteId: institute.id,
        studentId: proposal.studentId,
        studentCode: proposal.studentCode,
        source: "ai_voice_proposal",
        actionType: proposal.actionType,
        note: decision.reviewNote || `Approved AI proposal ${proposal.id}`,
        status: "pending",
        createdByUid: actor.uid,
        createdAt: now,
        updatedAt: now,
      } as never);
    }

    const next: VoiceAiActionProposalRecord = {
      ...proposal,
      reviewStatus: decision.status,
      reviewedByUid: actor.uid,
      reviewedAt: now,
      reviewNote: decision.reviewNote ?? null,
      linkedFollowUpId,
      updatedAt: now,
      feeMutationApplied: false,
    };
    tx.set(ref, next);
    return next;
  });

  _writeCount += 1;
  invalidateVoiceAiCache(institute.id, updated.studentId);
  await recordAuditLog({
    action: "VOICE_AI_PROPOSAL_REVIEWED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: proposalId,
    resourceType: "voice_ai_action_proposal",
    result: "success",
    metadata: { decision: decision.status },
  }).catch(() => undefined);

  return updated;
}

export async function getVoiceAiDefaulterPreview(
  actor: SessionUser,
  options: { category?: EligibilityCategory; limit?: number } = {}
): Promise<{
  items: Array<{
    student: MinimalStudentContext;
    eligibility: CommunicationEligibilityResult;
    overduePaise: number;
  }>;
  metrics: { reads: number; writes: number; cacheEntries: number };
}> {
  if (!hasStaffPermission(actor, "students:read") || !hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Requires students:read and fees:read permissions.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const maxItems = Math.min(50, Math.max(1, options.limit ?? 25));

  const studentsSnap = await studentsCollection()
    .where("instituteId", "==", institute.id)
    .limit(maxItems)
    .get();
  _readCount += 1;

  const items: Array<{
    student: MinimalStudentContext;
    eligibility: CommunicationEligibilityResult;
    overduePaise: number;
  }> = [];

  for (const doc of studentsSnap.docs) {
    const s = doc.data();
    const [planSnap, consentDoc] = await Promise.all([
      feePlansCol()
        .where("instituteId", "==", institute.id)
        .where("studentId", "==", s.id)
        .limit(1)
        .get(),
      consentCol().doc(`${institute.id}_${s.id}`).get(),
    ]);
    _readCount += 2;
    const plan = planSnap.docs[0]?.data() ?? null;
    const consent = consentDoc.exists ? (consentDoc.data() ?? null) : null;
    const feeSummary = computeAuthoritativeFeeSummary({ plan });
    const eligibility = evaluateCommunicationEligibility({
      student: s,
      feeSummary,
      consent,
    });
    if (options.category && eligibility.category !== options.category) continue;
    items.push({
      student: buildMinimalStudentContext(s),
      eligibility,
      overduePaise: feeSummary.overduePaise,
    });
  }

  return { items, metrics: getIntegrationDbMetrics() };
}
