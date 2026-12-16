import "server-only";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  feeReceiptsCollection,
  institutesCollection,
  studentsCollection,
} from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import { reconcileFeePlansWithPayments } from "@/lib/utils/fee-reconciliation";
import { recordAuditLog } from "./audit.service";
import { getInstitutePaymentSettingsById } from "./institute-ops.service";
import type { SessionUser } from "@/types/auth";
import type {
  FeePaymentRecord,
  StudentFeePlanRecord,
  StudentUpiPaymentClaimRecord,
} from "@/types/academic";
import type { FeeReceiptRecord } from "@/types/finance";

function upiClaimsCol() {
  return getAdminFirestore().collection(
    "student_upi_payment_claims"
  ) as CollectionReference<StudentUpiPaymentClaimRecord>;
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

export async function getStudentUpiPaymentContext(actor: SessionUser) {
  if (actor.role !== "student" || !actor.studentId || !actor.instituteId) {
    throw new AuthError(403, "FORBIDDEN", "Student authentication required.");
  }

  const db = getAdminFirestore();
  const [
    studentSnap,
    instSnap,
    plansSnap,
    paymentsSnap,
    refundsSnap,
    claimsSnap,
    upiSettings,
  ] = await Promise.all([
    studentsCollection().doc(actor.studentId).get(),
    institutesCollection().doc(actor.instituteId).get(),
    feePlansCol().where("studentId", "==", actor.studentId).get(),
    feePaymentsCol().where("studentId", "==", actor.studentId).get(),
    db.collection("fee_refunds").where("studentId", "==", actor.studentId).get(),
    upiClaimsCol().where("studentId", "==", actor.studentId).get(),
    getInstitutePaymentSettingsById(actor.instituteId),
  ]);

  const student = studentSnap.data();
  const institute = instSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== actor.instituteId) {
    throw new AuthError(403, "STUDENT_NOT_FOUND", "Student record not found.");
  }
  if (!instSnap.exists || !institute) {
    throw new AuthError(403, "INSTITUTE_NOT_FOUND", "Institute not found.");
  }

  const rawPlans = plansSnap.docs
    .map((d) => d.data())
    .filter((p) => p.instituteId === institute.id);
  const payments = paymentsSnap.docs
    .map((d) => d.data())
    .filter((p) => p.instituteId === institute.id);
  const refunds = refundsSnap.docs
    .map(
      (d) =>
        d.data() as {
          instituteId?: string;
          feePlanId?: string;
          amountPaise?: number;
          status?: string;
        }
    )
    .filter((r) => r.instituteId === institute.id);

  const { reconciledPlans: plans } = reconcileFeePlansWithPayments(
    rawPlans,
    payments,
    refunds
  );
  const claims = claimsSnap.docs
    .map((d) => d.data())
    .filter((c) => c.instituteId === institute.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    student: {
      id: student.id,
      studentCode: student.studentCode,
      fullName: student.fullName,
    },
    institute: {
      id: institute.id,
      name: institute.name,
    },
    upiSettings,
    plans,
    claims,
  };
}

export async function submitStudentUpiClaim(
  actor: SessionUser,
  input: {
    feePlanId: string;
    paymentScope: "full" | "partial";
    amountRupees: number;
    utrNumber: string;
    paymentDate: string;
    note?: string | undefined;
  }
): Promise<StudentUpiPaymentClaimRecord> {
  if (actor.role !== "student" || !actor.studentId || !actor.instituteId) {
    throw new AuthError(403, "FORBIDDEN", "Student authentication required.");
  }

  const cleanUtr = input.utrNumber.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,40}$/.test(cleanUtr)) {
    throw new AuthError(
      400,
      "INVALID_UTR",
      "Enter a valid UPI Transaction ID / UTR (6-40 alphanumeric characters)."
    );
  }

  const [studentSnap, planSnap, upiSettings, existingClaimsSnap] = await Promise.all([
    studentsCollection().doc(actor.studentId).get(),
    feePlansCol().doc(input.feePlanId).get(),
    getInstitutePaymentSettingsById(actor.instituteId),
    upiClaimsCol().where("instituteId", "==", actor.instituteId).get(),
  ]);

  const student = studentSnap.data();
  const plan = planSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== actor.instituteId) {
    throw new AuthError(403, "STUDENT_NOT_FOUND", "Student record not found.");
  }
  if (
    !planSnap.exists ||
    !plan ||
    plan.instituteId !== actor.instituteId ||
    plan.studentId !== actor.studentId
  ) {
    throw new AuthError(404, "FEE_PLAN_NOT_FOUND", "Fee plan not found.");
  }
  if (!upiSettings.configured) {
    throw new AuthError(
      400,
      "UPI_NOT_CONFIGURED",
      "Your institute has not configured an official UPI ID yet."
    );
  }
  if (plan.pendingPaise <= 0) {
    throw new AuthError(400, "NO_PENDING_DUES", "This fee plan has no pending balance.");
  }

  const amountPaise =
    input.paymentScope === "full"
      ? plan.pendingPaise
      : Math.round(input.amountRupees * 100);

  if (!Number.isInteger(amountPaise) || amountPaise < 100) {
    throw new AuthError(400, "INVALID_AMOUNT", "Minimum payment amount is ₹1.00.");
  }
  if (amountPaise > plan.pendingPaise) {
    throw new AuthError(
      400,
      "OVERPAYMENT",
      `Amount cannot exceed pending balance (₹${(plan.pendingPaise / 100).toFixed(2)}).`
    );
  }

  const duplicate = existingClaimsSnap.docs
    .map((d) => d.data())
    .find((c) => c.utrNumber === cleanUtr && c.status !== "rejected");
  if (duplicate) {
    throw new AuthError(
      409,
      "DUPLICATE_UTR",
      "This UPI Transaction ID / UTR has already been submitted."
    );
  }

  const id = generateId("UPI");
  const now = new Date().toISOString();
  const record: StudentUpiPaymentClaimRecord = {
    id,
    instituteId: actor.instituteId,
    studentId: student.id,
    studentCode: student.studentCode,
    studentName: student.fullName,
    feePlanId: plan.id,
    courseName: plan.courseName,
    amountPaise,
    paymentScope: input.paymentScope,
    upiId: upiSettings.upiId,
    upiDisplayName: upiSettings.upiDisplayName,
    utrNumber: cleanUtr,
    paymentDate: input.paymentDate.slice(0, 10) || now.slice(0, 10),
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    status: "pending_verification",
    createdAt: now,
    updatedAt: now,
  };

  await upiClaimsCol().doc(id).set(record);
  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: actor.instituteId,
    targetId: id,
    metadata: {
      event: "STUDENT_UPI_CLAIM_SUBMITTED",
      studentId: student.id,
      utrNumber: cleanUtr,
      amountPaise,
      status: "pending_verification",
    },
  });

  return record;
}

export async function listInstituteUpiClaims(
  actor: SessionUser
): Promise<StudentUpiPaymentClaimRecord[]> {
  if (!hasStaffPermission(actor, "fees:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await upiClaimsCol().where("instituteId", "==", institute.id).get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

export async function reviewInstituteUpiClaim(
  actor: SessionUser,
  input: {
    claimId: string;
    action: "approve" | "reject";
    rejectionReason?: string | undefined;
  }
): Promise<{ claim: StudentUpiPaymentClaimRecord; plan?: StudentFeePlanRecord }> {
  if (!hasStaffPermission(actor, "fees:write")) {
    throw new AuthError(403, "FORBIDDEN", "Missing fees:write permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();
  const claimRef = upiClaimsCol().doc(input.claimId);
  const now = new Date().toISOString();

  if (input.action === "reject") {
    const snap = await claimRef.get();
    const claim = snap.data();
    if (!snap.exists || !claim || claim.instituteId !== institute.id) {
      throw new AuthError(404, "CLAIM_NOT_FOUND", "UPI payment claim not found.");
    }
    if (claim.status !== "pending_verification") {
      throw new AuthError(409, "ALREADY_REVIEWED", `Claim is already ${claim.status}.`);
    }
    const reason =
      input.rejectionReason?.trim() || "UPI transaction could not be verified.";
    const updatedClaim: StudentUpiPaymentClaimRecord = {
      ...claim,
      status: "rejected",
      rejectionReason: reason,
      reviewedByUid: actor.uid,
      reviewedAt: now,
      updatedAt: now,
    };
    await claimRef.set(updatedClaim);

    const notifId = generateId("NTF");
    await db
      .collection("notifications")
      .doc(notifId)
      .set({
        id: notifId,
        instituteId: institute.id,
        studentId: claim.studentId,
        title: "UPI Payment Verification Rejected",
        message: `Your UPI payment claim of ₹${(claim.amountPaise / 100).toFixed(2)} (UTR: ${claim.utrNumber}) was not approved. Reason: ${reason}`,
        createdAt: now,
      });

    return { claim: updatedClaim };
  }

  // Approve atomically in a transaction
  const paymentId = generateId("FPM");
  const receiptId = generateId("RCP");
  const receiptNo = `RCP-${institute.code}-${new Date().getUTCFullYear()}-${Date.now()
    .toString()
    .slice(-5)}`;

  const result = await db.runTransaction(async (tx) => {
    const claimSnap = await tx.get(claimRef);
    const claim = claimSnap.data();
    if (!claimSnap.exists || !claim || claim.instituteId !== institute.id) {
      throw new AuthError(404, "CLAIM_NOT_FOUND", "UPI payment claim not found.");
    }
    if (claim.status !== "pending_verification") {
      throw new AuthError(409, "ALREADY_REVIEWED", `Claim is already ${claim.status}.`);
    }

    const planRef = feePlansCol().doc(claim.feePlanId);
    const planSnap = await tx.get(planRef);
    const plan = planSnap.data();
    if (!planSnap.exists || !plan || plan.instituteId !== institute.id) {
      throw new AuthError(404, "FEE_PLAN_NOT_FOUND", "Student fee plan not found.");
    }
    if (claim.amountPaise > plan.pendingPaise) {
      throw new AuthError(
        409,
        "OVERPAYMENT",
        `Claim amount exceeds current pending balance (₹${(plan.pendingPaise / 100).toFixed(2)}).`
      );
    }

    const updatedPlan: StudentFeePlanRecord = {
      ...plan,
      paidPaise: plan.paidPaise + claim.amountPaise,
      pendingPaise: plan.pendingPaise - claim.amountPaise,
      updatedAt: now,
    };
    tx.set(planRef, updatedPlan);

    const payment: FeePaymentRecord = {
      id: paymentId,
      receiptNo,
      instituteId: institute.id,
      feePlanId: plan.id,
      studentId: claim.studentId,
      studentName: claim.studentName,
      amountPaise: claim.amountPaise,
      paymentMode: "upi",
      note: `Student UPI Verified (UTR: ${claim.utrNumber})`,
      collectedByUid: actor.uid,
      paidAt: now,
      status: "posted",
      createdAt: now,
    };
    tx.set(feePaymentsCol().doc(paymentId), payment);

    const receipt: FeeReceiptRecord = {
      id: receiptId,
      receiptNumber: receiptNo,
      instituteId: institute.id,
      instituteName: institute.name,
      studentId: claim.studentId,
      studentCode: claim.studentCode,
      studentName: claim.studentName,
      courseName: claim.courseName,
      feePlanId: plan.id,
      paymentId,
      feePeriod: now.slice(0, 7),
      amountPaise: claim.amountPaise,
      discountPaise: plan.discountPaise,
      remainingDuesPaise: updatedPlan.pendingPaise,
      paymentMethod: "upi",
      transactionRef: claim.utrNumber,
      issuedByUid: actor.uid,
      issuedAt: now,
      status: "issued",
    };
    tx.set(feeReceiptsCollection().doc(receiptId), receipt);

    const updatedClaim: StudentUpiPaymentClaimRecord = {
      ...claim,
      status: "approved",
      feePaymentId: paymentId,
      receiptNo,
      reviewedByUid: actor.uid,
      reviewedAt: now,
      updatedAt: now,
    };
    tx.set(claimRef, updatedClaim);

    return { claim: updatedClaim, plan: updatedPlan };
  });

  const notifId = generateId("NTF");
  await db
    .collection("notifications")
    .doc(notifId)
    .set({
      id: notifId,
      instituteId: institute.id,
      studentId: result.claim.studentId,
      title: "UPI Payment Verified & Receipt Issued",
      message: `Your payment of ₹${(result.claim.amountPaise / 100).toFixed(2)} (UTR: ${result.claim.utrNumber}) has been verified. Receipt No: ${receiptNo}. Remaining balance: ₹${(result.plan.pendingPaise / 100).toFixed(2)}.`,
      createdAt: now,
    });

  await recordAuditLog({
    action: "STUDENT_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: result.claim.id,
    metadata: {
      event: "STUDENT_UPI_CLAIM_APPROVED",
      studentId: result.claim.studentId,
      utrNumber: result.claim.utrNumber,
      amountPaise: result.claim.amountPaise,
      receiptNo,
    },
  });

  return result;
}
