import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { AuthError } from "@/lib/security/session";
import { recordAuditLog } from "./audit.service";
import type { SessionUser } from "@/types/auth";
import type { StudentRecord } from "@/types/domain";

export interface CertificateEligibilitySettings {
  enableDurationRestriction: boolean;
  allowEarlyIssuance: boolean;
  requireCourseCompletion: boolean;
  requireExamResult: boolean;
  requirePassingMarks: boolean;
  allowManualOverride: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_ELIGIBILITY_SETTINGS: CertificateEligibilitySettings = {
  enableDurationRestriction: true,
  allowEarlyIssuance: false,
  requireCourseCompletion: false,
  requireExamResult: false,
  requirePassingMarks: false,
  allowManualOverride: false,
};

function settingsDoc() {
  return getAdminFirestore()
    .collection("platform_settings")
    .doc("certificate_eligibility");
}

export async function getCertificateEligibilitySettings(): Promise<CertificateEligibilitySettings> {
  const snap = await settingsDoc().get();
  if (!snap.exists) {
    return DEFAULT_ELIGIBILITY_SETTINGS;
  }
  return {
    ...DEFAULT_ELIGIBILITY_SETTINGS,
    ...(snap.data() as Partial<CertificateEligibilitySettings>),
  };
}

export async function updateCertificateEligibilitySettings(
  actor: SessionUser,
  input: Partial<CertificateEligibilitySettings>
): Promise<CertificateEligibilitySettings> {
  const current = await getCertificateEligibilitySettings();
  const next: CertificateEligibilitySettings = {
    ...current,
    ...input,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.email || actor.uid,
  };
  await settingsDoc().set(next, { merge: true });
  await recordAuditLog({
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: actor.instituteId,
    action: "certificate_eligibility_updated" as never,
    targetId: "certificate_eligibility",
    metadata: {
      enableDurationRestriction: next.enableDurationRestriction,
      allowEarlyIssuance: next.allowEarlyIssuance,
      requireExamResult: next.requireExamResult,
      requirePassingMarks: next.requirePassingMarks,
      allowManualOverride: next.allowManualOverride,
    },
  });
  return next;
}

function addMonthsSafe(baseIso: string, months: number): Date {
  const d = new Date(baseIso);
  if (Number.isNaN(d.getTime())) return new Date();
  const target = new Date(d.getTime());
  target.setUTCMonth(target.getUTCMonth() + months);
  return target;
}

export async function assertCertificateEligibility(
  instituteId: string,
  student: StudentRecord,
  options?: {
    overrideReason?: string | undefined;
    actor?: SessionUser | undefined;
  }
): Promise<void> {
  const settings = await getCertificateEligibilitySettings();
  const db = getAdminFirestore();

  if (settings.enableDurationRestriction && !settings.allowEarlyIssuance) {
    let durationMonths = 0;
    if (student.courseId) {
      const cSnap = await db.collection("courses").doc(student.courseId).get();
      const cData = cSnap.data() as { durationMonths?: number } | undefined;
      if (typeof cData?.durationMonths === "number") {
        durationMonths = cData.durationMonths;
      }
    }

    if (durationMonths > 0) {
      const startIso = student.admissionDate || student.createdAt;
      const eligibleDate = addMonthsSafe(startIso, durationMonths);
      const now = new Date();
      if (now.getTime() < eligibleDate.getTime()) {
        const canOverride =
          settings.allowManualOverride &&
          Boolean(options?.overrideReason?.trim()) &&
          (options?.actor?.role === "super_admin" ||
            options?.actor?.role === "institute_admin");

        if (canOverride && options?.actor) {
          await recordAuditLog({
            actorUid: options.actor.uid,
            actorRole: options.actor.role,
            instituteId,
            action: "certificate_eligibility_override" as never,
            targetId: student.id,
            metadata: {
              override: true,
              reason: options.overrideReason?.trim() ?? "",
              eligibleDate: eligibleDate.toISOString().slice(0, 10),
              actualIssueDate: now.toISOString().slice(0, 10),
            },
          });
        } else {
          const eligibleDateStr = eligibleDate.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "long",
            year: "numeric",
          });
          throw new AuthError(
            403,
            "COURSE_DURATION_NOT_COMPLETED",
            `Certificate cannot be issued yet. The student's course duration is not completed. Eligible certificate issue date: ${eligibleDateStr}.`
          );
        }
      }
    }
  }

  if (settings.requireExamResult || settings.requirePassingMarks) {
    const mSnap = await db
      .collection("marksheets")
      .where("instituteId", "==", instituteId)
      .where("studentId", "==", student.id)
      .get();

    if (mSnap.empty) {
      throw new AuthError(
        403,
        "EXAM_RESULT_REQUIRED",
        "Certificate cannot be issued. Final examination result / marksheet is required."
      );
    }

    if (settings.requirePassingMarks) {
      const hasPass = mSnap.docs.some((d) => {
        const data = d.data() as { result?: string; percentage?: number };
        return (
          data.result === "PASS" ||
          (typeof data.percentage === "number" && data.percentage >= 40)
        );
      });
      if (!hasPass) {
        throw new AuthError(
          403,
          "PASSING_MARKS_REQUIRED",
          "Certificate cannot be issued. Student has not met the minimum passing marks."
        );
      }
    }
  }
}
