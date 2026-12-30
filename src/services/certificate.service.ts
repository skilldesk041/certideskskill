import "server-only";
import { randomBytes } from "crypto";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { institutesCollection, studentsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId, generateVerificationId } from "@/lib/utils/ids";
import { computeCourseCountdown } from "@/lib/utils/course-countdown";
import { applyWalletDebitInTransaction } from "./wallet.service";
import { recordAuditLog } from "./audit.service";
import { getEffectivePlatformPricing } from "./su-platform.service";
import { readIssuanceCertificateTemplate } from "./template-studio.service";
import {
  buildCertificatePrintData,
  CERTIFICATE_PRINT_SNAPSHOTS,
  type CertificatePrintSnapshot,
} from "./certificate-print-data";
import { applyRoyalBranding, ROYAL_ACADEMIC_KEY } from "@/lib/pdf/royal-academic";
import { validateCertificateBeforeExport } from "@/lib/pdf/certificate-validation";
import { getServerEnv } from "@/config/env.server";
import type { CertificateBranding } from "@/lib/validation/certificate-branding";
import type { SessionUser } from "@/types/auth";
import type { CertificateRecord, CertificateTemplateId } from "@/types/academic";

function certificatesCol() {
  return getAdminFirestore().collection(
    "certificates"
  ) as CollectionReference<CertificateRecord>;
}

export async function listInstituteCertificates(
  actor: SessionUser
): Promise<CertificateRecord[]> {
  if (!hasStaffPermission(actor, "certificates:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing certificates:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const snap = await certificatesCol().where("instituteId", "==", institute.id).get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    .slice(0, 200);
}

export async function issueCertificate(
  actor: SessionUser,
  input: {
    studentId: string;
    templateId: CertificateTemplateId;
    grade: string;
    overrideReason?: string | undefined;
    confirmEarlyCharge?: boolean | undefined;
    idempotencyKey?: string | undefined;
  }
): Promise<CertificateRecord> {
  if (!hasStaffPermission(actor, "certificates:issue")) {
    throw new AuthError(403, "FORBIDDEN", "Missing certificates:issue permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const db = getAdminFirestore();

  const [studentSnap, existingCertSnap, platformPricing] = await Promise.all([
    studentsCollection().doc(input.studentId).get(),
    certificatesCol()
      .where("instituteId", "==", institute.id)
      .where("studentId", "==", input.studentId)
      .get(),
    getEffectivePlatformPricing().catch(() => null),
  ]);

  const student = studentSnap.data();
  if (!studentSnap.exists || !student || student.instituteId !== institute.id) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }

  const existingIssued = existingCertSnap.docs
    .map((d) => d.data())
    .find((c) => c.status === "issued");
  if (existingIssued) {
    if (input.idempotencyKey) {
      return existingIssued;
    }
    throw new AuthError(
      409,
      "DUPLICATE_CERTIFICATE",
      `Certificate ${existingIssued.certificateNumber} is already issued for this student.`
    );
  }

  if (student.studentType === "certificate_only" && student.status !== "completed") {
    throw new AuthError(
      409,
      "CERTIFICATE_COMPLETION_REQUIRED",
      "Mark the Certificate Only student Completed before issuing a certificate."
    );
  }

  const feePlansQuery = db
    .collection("student_fee_plans")
    .where("instituteId", "==", institute.id)
    .where("studentId", "==", student.id);
  const feePlansSnap = await feePlansQuery.get();
  const pendingFeePaise = feePlansSnap.docs
    .map((d) => d.data() as { instituteId?: string; pendingPaise?: number })
    .filter((p) => p.instituteId === institute.id)
    .reduce((sum, p) => sum + Math.max(0, Number(p.pendingPaise ?? 0)), 0);

  if (pendingFeePaise > 0) {
    throw new AuthError(
      402,
      "FEE_PENDING",
      `Pay Your Total Fee to Generate Certificate. Pending balance: ₹${(pendingFeePaise / 100).toFixed(2)}.`
    );
  }

  const countdown = computeCourseCountdown(student);
  const isEarlyIssuance =
    student.studentType !== "certificate_only" &&
    countdown.hasValidEndDate &&
    !countdown.isCompleted;

  const earlyEnabled =
    platformPricing?.earlyCertificateChargeEnabled ??
    institute.pricing.earlyCertificateChargeEnabled ??
    true;
  const earlyChargePaise =
    platformPricing?.earlyCertificateChargePaise ??
    institute.pricing.earlyCertificateChargePaise ??
    100000;
  const disabledPolicy =
    platformPricing?.earlyCertificateDisabledPolicy ??
    institute.pricing.earlyCertificateDisabledPolicy ??
    "free";

  let applicableFeePaise = institute.pricing.certificateFeePaise;

  if (isEarlyIssuance) {
    if (!earlyEnabled && disabledPolicy === "block") {
      throw new AuthError(
        403,
        "EARLY_ISSUANCE_BLOCKED",
        `Early certificate issuance is blocked until course completion (${countdown.endDate}).`
      );
    }
    applicableFeePaise = earlyEnabled ? Math.max(0, earlyChargePaise) : 0;
    if (applicableFeePaise > 0 && !input.confirmEarlyCharge) {
      throw new AuthError(
        409,
        "EARLY_CHARGE_CONFIRMATION_REQUIRED",
        `Course ends on ${countdown.endDate}. Early issuance incurs ₹${(applicableFeePaise / 100).toFixed(2)}.`
      );
    }
  }

  const certId = generateId("CRT");
  const year = new Date().getUTCFullYear();
  const serial = randomBytes(3).toString("hex").toUpperCase();
  const certificateNumber = `CERT-${year}-${serial}`;
  const verificationId = generateVerificationId("VER");
  const now = new Date().toISOString();

  const baseRecord: CertificateRecord = {
    id: certId,
    certificateNumber,
    verificationId,
    instituteId: institute.id,
    instituteName: institute.name,
    studentId: student.id,
    studentCode: student.studentCode,
    studentName: student.fullName,
    courseName: student.courseName,
    templateId: "classic",
    grade: input.grade || "A",
    status: "issued",
    revokeReason: null,
    issuedByUid: actor.uid,
    issuedAt: now,
    updatedAt: now,
  };

  const record = await db.runTransaction(async (tx) => {
    const instRef = institutesCollection().doc(institute.id);
    const instSnap = await tx.get(instRef);
    const latestInst = instSnap.data();
    if (!instSnap.exists || !latestInst || latestInst.status !== "active") {
      throw new AuthError(423, "INSTITUTE_SUSPENDED", "Institute is not active.");
    }
    const latestStudent = (await tx.get(studentsCollection().doc(student.id))).data();
    if (
      !latestStudent ||
      latestStudent.instituteId !== institute.id ||
      latestStudent.studentType !== student.studentType
    ) {
      throw new AuthError(
        409,
        "STUDENT_CHANGED",
        "Student record changed. Review eligibility and try again."
      );
    }
    if (latestStudent.studentType === "certificate_only") {
      if (latestStudent.status !== "completed") {
        throw new AuthError(
          409,
          "CERTIFICATE_COMPLETION_REQUIRED",
          "Mark the Certificate Only student Completed before issuing a certificate."
        );
      }
      const latestPlans = await tx.get(feePlansQuery);
      if (
        latestPlans.empty ||
        latestPlans.docs.some((doc) => (doc.data().pendingPaise ?? 0) > 0)
      ) {
        throw new AuthError(
          409,
          "CERTIFICATE_FEE_UNSETTLED",
          "Settle the certificate fee before issuing a certificate."
        );
      }
    }

    const selection = await readIssuanceCertificateTemplate(tx);
    const preset = selection.template;
    const royal = preset.presetKey === ROYAL_ACADEMIC_KEY;
    const record: CertificateRecord = {
      ...baseRecord,
      templateId: royal ? ROYAL_ACADEMIC_KEY : "classic",
      templateVersion: {
        templateId: preset.id,
        version: preset.version,
        name: preset.name,
      },
    };
    const verifyUrl = `${getServerEnv().APP_BASE_URL.replace(/\/+$/, "")}/verify/certificate/${encodeURIComponent(verificationId)}`;
    let branding: CertificateBranding = {};
    const placeholders = await buildCertificatePrintData(db, record, student, {
      institute: latestInst,
      verifyUrl,
      onBranding: (settings) => {
        branding = settings;
      },
    });
    if (royal) record.grade = placeholders.grade ?? "";
    else {
      placeholders.grade ||= record.grade;
      record.grade = placeholders.grade;
      placeholders.duration ||= placeholders.course_duration ?? "";
      placeholders.institute_address ||= latestInst.address;
    }
    const template = royal ? applyRoyalBranding(preset, branding) : preset;
    const validation = validateCertificateBeforeExport({
      template,
      placeholders,
      verifyUrl,
    });
    if (!validation.valid) {
      throw new AuthError(
        409,
        "CERTIFICATE_VALIDATION_FAILED",
        validation.errors.join(" ")
      );
    }
    const snapshot: CertificatePrintSnapshot = {
      instituteId: institute.id,
      template,
      placeholders,
      verifyUrl,
    };
    if (Buffer.byteLength(JSON.stringify(snapshot)) > 2_000_000) {
      throw new AuthError(
        409,
        "CERTIFICATE_ASSETS_TOO_LARGE",
        "Certificate template assets exceed 2 MB limit. Reduce image sizes before issuing."
      );
    }
    selection.initialize();

    if (applicableFeePaise > 0) {
      applyWalletDebitInTransaction(tx, latestInst, {
        instituteId: institute.id,
        amountPaise: applicableFeePaise,
        reason: isEarlyIssuance ? "early_certificate_issue" : "certificate_issue",
        ledgerType: "certificate_debit",
        referenceId: certId,
        actorUid: actor.uid,
        note: isEarlyIssuance
          ? `Early certificate issuance (${certificateNumber}) for ${student.studentCode}`
          : `Certificate issuance (${certificateNumber}) for ${student.studentCode}`,
        metadata: {
          studentId: student.id,
          certificateId: certId,
          earlyIssuance: isEarlyIssuance ? "true" : "false",
        },
      });
    }

    tx.set(certificatesCol().doc(certId), record);
    tx.set(db.collection(CERTIFICATE_PRINT_SNAPSHOTS).doc(certId), snapshot);
    await recordAuditLog(
      {
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: institute.id,
        targetId: certId,
        metadata: {
          certificateNumber,
          verificationId,
          templateId: preset.id,
          version: preset.version,
        },
      },
      tx
    );
    return record;
  });

  return record;
}

export async function revokeCertificate(
  actor: SessionUser,
  certificateId: string,
  reason: string
): Promise<CertificateRecord> {
  if (!hasStaffPermission(actor, "certificates:issue")) {
    throw new AuthError(403, "FORBIDDEN", "Missing certificates:issue permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const ref = certificatesCol().doc(certificateId);
  const snap = await ref.get();
  const existing = snap.data();

  if (!snap.exists || !existing || existing.instituteId !== institute.id) {
    throw new AuthError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found.");
  }

  const now = new Date().toISOString();
  const updated: CertificateRecord = {
    ...existing,
    status: "revoked",
    revokeReason: reason,
    updatedAt: now,
  };

  await ref.set(updated);

  await recordAuditLog({
    action: "INSTITUTE_UPDATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: certificateId,
    metadata: { revoked: true, reason },
  });

  return updated;
}

export async function getCertificateByVerificationId(
  verificationId: string
): Promise<CertificateRecord | null> {
  const trimmed = verificationId.trim();
  if (!trimmed) return null;

  const exactSnap = await certificatesCol()
    .where("verificationId", "==", trimmed)
    .limit(1)
    .get();
  if (exactSnap.docs[0]?.data()) {
    return exactSnap.docs[0].data();
  }

  const upper = trimmed.toUpperCase();
  if (upper !== trimmed) {
    const upperSnap = await certificatesCol()
      .where("verificationId", "==", upper)
      .limit(1)
      .get();
    if (upperSnap.docs[0]?.data()) {
      return upperSnap.docs[0].data();
    }
  }

  const docSnap = await certificatesCol().doc(trimmed).get();
  return docSnap.exists ? (docSnap.data() ?? null) : null;
}

export async function listStudentOwnCertificates(
  studentId: string,
  instituteId: string
): Promise<CertificateRecord[]> {
  const snap = await certificatesCol().where("studentId", "==", studentId).get();
  return snap.docs
    .map((d) => d.data())
    .filter((c) => c.instituteId === instituteId)
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
}
