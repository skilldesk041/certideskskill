import "server-only";
import { createHash, randomBytes } from "crypto";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection, usersCollection } from "@/lib/firebase/firestore";
import { AuthError } from "@/lib/security/session";
import { recordAuditLog } from "./audit.service";

export interface StudentActivationTokenRecord {
  tokenHash: string;
  studentId: string;
  instituteId: string;
  authUid: string;
  studentCode: string;
  studentName: string;
  status: "pending" | "used" | "revoked";
  purpose: "student_activation";
  expiresAt: string;
  usedAt?: string | null;
  createdAt: string;
}

export function hashActivationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

function tokensCol() {
  return getAdminFirestore().collection("student_activation_tokens");
}

/**
 * Generates a single-use, cryptographically random activation token.
 * Stores ONLY the SHA-256 hash in Firestore; never stores or exposes raw password in URLs.
 */
export async function createStudentActivationToken(params: {
  studentId: string;
  instituteId: string;
  authUid: string;
  studentCode: string;
  studentName: string;
  expiryHours?: number;
}): Promise<{ rawToken: string; expiresAt: string }> {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashActivationToken(rawToken);
  const hours = Math.max(1, Math.min(168, params.expiryHours ?? 24));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();

  const record: StudentActivationTokenRecord = {
    tokenHash,
    studentId: params.studentId,
    instituteId: params.instituteId,
    authUid: params.authUid,
    studentCode: params.studentCode,
    studentName: params.studentName,
    status: "pending",
    purpose: "student_activation",
    expiresAt,
    usedAt: null,
    createdAt: now.toISOString(),
  };

  await tokensCol().doc(tokenHash).set(record);
  return { rawToken, expiresAt };
}

export async function inspectStudentActivationToken(rawToken: string): Promise<{
  studentCode: string;
  studentName: string;
  expiresAt: string;
}> {
  const trimmed = rawToken.trim();
  if (!trimmed) {
    throw new AuthError(400, "TOKEN_INVALID", "Activation token is required.");
  }
  const tokenHash = hashActivationToken(trimmed);
  const snap = await tokensCol().doc(tokenHash).get();
  if (!snap.exists) {
    throw new AuthError(404, "TOKEN_INVALID", "Invalid or unknown activation link.");
  }
  const record = snap.data() as StudentActivationTokenRecord;
  if (record.status === "used") {
    throw new AuthError(
      410,
      "TOKEN_USED",
      "This activation link has already been used. Please log in with your password."
    );
  }
  if (record.status !== "pending") {
    throw new AuthError(410, "TOKEN_REVOKED", "This activation link is no longer valid.");
  }
  if (Date.now() > Date.parse(record.expiresAt)) {
    throw new AuthError(
      410,
      "TOKEN_EXPIRED",
      "This activation link has expired. Ask your institute to resend a new link."
    );
  }
  return {
    studentCode: record.studentCode,
    studentName: record.studentName,
    expiresAt: record.expiresAt,
  };
}

export async function completeStudentActivation(params: {
  rawToken: string;
  newPassword: string;
}): Promise<{
  studentId: string;
  studentCode: string;
  loginEmail: string;
}> {
  const trimmed = params.rawToken.trim();
  if (!trimmed) {
    throw new AuthError(400, "TOKEN_INVALID", "Activation token is required.");
  }
  if (params.newPassword.length < 8) {
    throw new AuthError(
      400,
      "WEAK_PASSWORD",
      "Password must be at least 8 characters long."
    );
  }

  const tokenHash = hashActivationToken(trimmed);
  const db = getAdminFirestore();
  const tokenRef = tokensCol().doc(tokenHash);

  const record = await db.runTransaction(async (tx) => {
    const snap = await tx.get(tokenRef);
    if (!snap.exists) {
      throw new AuthError(404, "TOKEN_INVALID", "Invalid activation link.");
    }
    const data = snap.data() as StudentActivationTokenRecord;
    if (data.status === "used") {
      throw new AuthError(
        410,
        "TOKEN_USED",
        "This activation link has already been used."
      );
    }
    if (data.status !== "pending") {
      throw new AuthError(
        410,
        "TOKEN_REVOKED",
        "This activation link is no longer valid."
      );
    }
    if (Date.now() > Date.parse(data.expiresAt)) {
      throw new AuthError(410, "TOKEN_EXPIRED", "This activation link has expired.");
    }
    const nowIso = new Date().toISOString();
    tx.update(tokenRef, { status: "used", usedAt: nowIso });
    return data;
  });

  const auth = getAdminAuth();
  const userRecord = await auth.getUser(record.authUid);
  await auth.updateUser(record.authUid, {
    password: params.newPassword,
    disabled: false,
  });

  const existingClaims = userRecord.customClaims ?? {};
  await auth.setCustomUserClaims(record.authUid, {
    ...existingClaims,
    mustChangePassword: false,
  });

  const nowIso = new Date().toISOString();
  await Promise.all([
    usersCollection()
      .doc(record.authUid)
      .update({ mustChangePassword: false, updatedAt: nowIso })
      .catch(() => undefined),
    studentsCollection()
      .doc(record.studentId)
      .update({ updatedAt: nowIso })
      .catch(() => undefined),
  ]);

  await recordAuditLog({
    action: "PASSWORD_CHANGED",
    actorUid: record.authUid,
    actorRole: "student",
    instituteId: record.instituteId,
    targetId: record.studentId,
    metadata: { via: "activation_token", studentCode: record.studentCode },
  });

  return {
    studentId: record.studentId,
    studentCode: record.studentCode,
    loginEmail:
      userRecord.email ??
      `${record.studentCode.toLowerCase()}@student.certidesk.internal`,
  };
}
