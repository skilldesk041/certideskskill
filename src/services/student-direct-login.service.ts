import "server-only";
import crypto from "crypto";
import QRCode from "qrcode";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import { institutesCollection, studentsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { generateId } from "@/lib/utils/ids";
import { recordAuditLog } from "./audit.service";
import type { SessionUser } from "@/types/auth";

export interface StudentDirectLoginTokenRecord {
  id: string;
  tokenHash: string;
  purpose: "qr_login" | "direct_login";
  studentId: string;
  studentCode: string;
  instituteId: string;
  uid: string;
  consumed: boolean;
  consumedAt?: string | undefined;
  expiresAt: string;
  createdByUid: string;
  createdAt: string;
}

function directLoginTokensCol() {
  return getAdminFirestore().collection(
    "student_direct_login_tokens"
  ) as CollectionReference<StudentDirectLoginTokenRecord>;
}

export function hashDirectLoginToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function createStudentDirectLoginToken(
  actor: SessionUser,
  input: {
    studentId: string;
    purpose: "qr_login" | "direct_login";
    origin: string;
    expiryMinutes?: number | undefined;
  }
): Promise<{
  tokenId: string;
  loginUrl: string;
  permanentLoginUrl: string;
  qrDataUrl?: string | undefined;
  expiresAt: string;
  expiresInMinutes: number;
  studentName: string;
  studentCode: string;
  studentPhone: string;
  instituteName: string;
}> {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const institute = await resolveAuthorizedInstitute(actor);
  const stuSnap = await studentsCollection().doc(input.studentId).get();
  const student = stuSnap.data();
  if (
    !stuSnap.exists ||
    !student ||
    student.instituteId !== institute.id ||
    student.deletedAt
  ) {
    throw new AuthError(404, "STUDENT_NOT_FOUND", "Student not found.");
  }
  if (student.status !== "active") {
    throw new AuthError(403, "STUDENT_DISABLED", "Student account is disabled.");
  }

  const defaultMinutes = input.purpose === "qr_login" ? 15 : 24 * 60;
  const expiresInMinutes = Math.min(
    Math.max(input.expiryMinutes ?? defaultMinutes, 5),
    7 * 24 * 60
  );

  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = hashDirectLoginToken(rawToken);
  const id = generateId("SDL");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInMinutes * 60 * 1000).toISOString();

  const record: StudentDirectLoginTokenRecord = {
    id,
    tokenHash,
    purpose: input.purpose,
    studentId: student.id,
    studentCode: student.studentCode,
    instituteId: institute.id,
    uid: student.uid,
    consumed: false,
    expiresAt,
    createdByUid: actor.uid,
    createdAt: now.toISOString(),
  };

  await directLoginTokensCol().doc(id).set(record);

  const baseOrigin = input.origin.replace(/\/$/, "");
  const loginUrl = `${baseOrigin}/student/direct-login?token=${encodeURIComponent(rawToken)}`;
  const permanentLoginUrl = `${baseOrigin}/student/login`;

  const qrDataUrl =
    input.purpose === "qr_login"
      ? await QRCode.toDataURL(loginUrl, { width: 240, margin: 1 })
      : undefined;

  await recordAuditLog({
    action: "STUDENT_ACCESS_RESET",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: institute.id,
    targetId: student.id,
    metadata: {
      event:
        input.purpose === "qr_login"
          ? "STUDENT_QR_LOGIN_GENERATED"
          : "STUDENT_DIRECT_LOGIN_LINK_GENERATED",
      tokenId: id,
      expiresInMinutes,
    },
  });

  return {
    tokenId: id,
    loginUrl,
    permanentLoginUrl,
    ...(qrDataUrl ? { qrDataUrl } : {}),
    expiresAt,
    expiresInMinutes,
    studentName: student.fullName,
    studentCode: student.studentCode,
    studentPhone: student.phone,
    instituteName: institute.name,
  };
}

export async function redeemStudentDirectLoginToken(rawToken: string): Promise<{
  customToken: string;
  studentName: string;
  studentCode: string;
  instituteName: string;
}> {
  const clean = rawToken.trim();
  if (clean.length < 20) {
    throw new AuthError(400, "INVALID_TOKEN", "Invalid or malformed login token.");
  }

  const tokenHash = hashDirectLoginToken(clean);
  const db = getAdminFirestore();
  const snap = await directLoginTokensCol()
    .where("tokenHash", "==", tokenHash)
    .limit(1)
    .get();

  const doc = snap.docs[0];
  if (!doc) {
    throw new AuthError(404, "TOKEN_NOT_FOUND", "Login link is invalid or expired.");
  }

  const nowIso = new Date().toISOString();

  const redeemed = await db.runTransaction(async (tx) => {
    const freshSnap = await tx.get(doc.ref);
    const tokenDoc = freshSnap.data();
    if (!freshSnap.exists || !tokenDoc) {
      throw new AuthError(404, "TOKEN_NOT_FOUND", "Login link is invalid.");
    }
    if (tokenDoc.consumed) {
      throw new AuthError(
        410,
        "TOKEN_USED",
        "This single-use login link has already been used. Request a new one from your institute."
      );
    }
    if (tokenDoc.expiresAt <= nowIso) {
      throw new AuthError(
        410,
        "TOKEN_EXPIRED",
        "This login link has expired. Request a new one from your institute."
      );
    }

    const [stuSnap, instSnap] = await Promise.all([
      tx.get(studentsCollection().doc(tokenDoc.studentId)),
      tx.get(institutesCollection().doc(tokenDoc.instituteId)),
    ]);

    const student = stuSnap.data();
    const institute = instSnap.data();
    if (!stuSnap.exists || !student || student.status !== "active" || student.deletedAt) {
      throw new AuthError(403, "STUDENT_DISABLED", "Student account is not active.");
    }
    if (!instSnap.exists || !institute || institute.status !== "active") {
      throw new AuthError(423, "INSTITUTE_SUSPENDED", "Institute is not active.");
    }

    tx.update(doc.ref, {
      consumed: true,
      consumedAt: nowIso,
    });

    return {
      uid: student.uid,
      studentId: student.id,
      studentName: student.fullName,
      studentCode: student.studentCode,
      instituteId: institute.id,
      instituteName: institute.name,
    };
  });

  const customToken = await getAdminAuth().createCustomToken(redeemed.uid, {
    role: "student",
    instituteId: redeemed.instituteId,
    studentId: redeemed.studentId,
  });

  return {
    customToken,
    studentName: redeemed.studentName,
    studentCode: redeemed.studentCode,
    instituteName: redeemed.instituteName,
  };
}
