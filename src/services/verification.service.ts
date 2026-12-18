import "server-only";
import { isStudentPhotoFrame } from "@/lib/pdf/certificate-placeholders";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { institutesCollection, studentsCollection } from "@/lib/firebase/firestore";
import type { CertificateRecord, StudentMarksheetRecord } from "@/types/academic";
import { ROYAL_ACADEMIC_KEY } from "@/lib/pdf/royal-academic";
import {
  CERTIFICATE_PRINT_SNAPSHOTS,
  type CertificatePrintSnapshot,
} from "./certificate-print-data";

export interface PublicCertificateVerificationResult {
  documentType: "certificate";
  verificationId: string;
  certificateNumber: string;
  status: "issued" | "revoked";
  revokeReason: string | null;
  studentName: string;
  studentCode: string;
  studentPhotoUrl: string | null;
  courseName: string;
  sessionLabel: string | null;
  grade: string;
  instituteName: string;
  instituteLogoUrl: string | null;
  issuedAt: string;
}

export interface PublicMarksheetVerificationResult {
  documentType: "marksheet";
  verificationId: string;
  marksheetId: string;
  status: "issued" | "revoked";
  revokeReason: string | null;
  studentName: string;
  studentCode: string;
  studentPhotoUrl: string | null;
  courseName: string;
  examTitle: string;
  sessionLabel: string | null;
  marks: { subjectName: string; maxMarks: number; obtainedMarks: number }[];
  totalMax: number;
  totalObtained: number;
  percentage: number;
  grade: string;
  result: "PASS" | "FAIL";
  instituteName: string;
  instituteLogoUrl: string | null;
  issuedAt: string;
}

export type PublicVerificationResult =
  PublicCertificateVerificationResult | PublicMarksheetVerificationResult;

function normalizeVerificationToken(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

async function fetchPublicStudentAndInstituteContext(
  instituteId: string,
  studentId: string
): Promise<{
  instituteLogoUrl: string | null;
  instituteNameFallback: string | null;
  studentPhotoUrl: string | null;
  sessionLabel: string | null;
  courseNameFallback: string | null;
}> {
  const [instSnap, stuSnap] = await Promise.all([
    institutesCollection()
      .doc(instituteId)
      .get()
      .catch(() => null),
    studentsCollection()
      .doc(studentId)
      .get()
      .catch(() => null),
  ]);
  const inst = instSnap?.data() as
    | { name?: string; logoUrl?: string | null; branding?: { logoUrl?: string } }
    | undefined;
  const stu = stuSnap?.data() as
    | {
        photoUrl?: string | null;
        photoDataUrl?: string | null;
        sessionFromDate?: string;
        sessionToDate?: string;
        courseName?: string;
      }
    | undefined;

  const sessionLabel =
    stu?.sessionFromDate && stu?.sessionToDate
      ? `${stu.sessionFromDate} to ${stu.sessionToDate}`
      : null;

  return {
    instituteLogoUrl: inst?.logoUrl ?? inst?.branding?.logoUrl ?? null,
    instituteNameFallback: inst?.name ?? null,
    studentPhotoUrl: stu?.photoUrl ?? stu?.photoDataUrl ?? null,
    sessionLabel,
    courseNameFallback: stu?.courseName ?? null,
  };
}

/**
 * Verifies a Certificate strictly against the `certificates` collection.
 * Never queries `marksheets`.
 */
export async function verifyCertificatePublic(
  rawId: string
): Promise<PublicCertificateVerificationResult | null> {
  const token = normalizeVerificationToken(rawId);
  if (!token) return null;

  const db = getAdminFirestore();
  const col = db.collection("certificates");

  let cert: CertificateRecord | undefined;

  const exactSnap = await col.where("verificationId", "==", token).limit(1).get();
  cert = exactSnap.docs[0]?.data() as CertificateRecord | undefined;

  if (!cert) {
    const upper = token.toUpperCase();
    if (upper !== token) {
      const upperSnap = await col.where("verificationId", "==", upper).limit(1).get();
      cert = upperSnap.docs[0]?.data() as CertificateRecord | undefined;
    }
  }

  if (!cert) {
    const numSnap = await col
      .where("certificateNumber", "==", token.toUpperCase())
      .limit(1)
      .get();
    cert = numSnap.docs[0]?.data() as CertificateRecord | undefined;
  }

  if (!cert) {
    const docSnap = await col.doc(token).get();
    if (docSnap.exists) {
      cert = docSnap.data() as CertificateRecord | undefined;
    }
  }

  if (!cert) return null;

  const royal = cert.templateId === ROYAL_ACADEMIC_KEY;
  const immutable = Boolean(cert.templateVersion) || royal;
  const saved = immutable
    ? ((await db.collection(CERTIFICATE_PRINT_SNAPSHOTS).doc(cert.id).get()).data() as
        CertificatePrintSnapshot | undefined)
    : undefined;
  const snapshot = saved?.instituteId === cert.instituteId ? saved : undefined;
  const ctx = immutable
    ? null
    : await fetchPublicStudentAndInstituteContext(cert.instituteId, cert.studentId);
  const publishedPhoto = snapshot?.template.elements.some(
    (element) =>
      isStudentPhotoFrame(element) && element.visible !== false && element.opacity !== 0
  );

  return {
    documentType: "certificate",
    verificationId: cert.verificationId || cert.id,
    certificateNumber: cert.certificateNumber,
    status: cert.status === "revoked" ? "revoked" : "issued",
    revokeReason: cert.revokeReason ?? null,
    studentName: cert.studentName,
    studentCode: cert.studentCode,
    studentPhotoUrl: immutable
      ? publishedPhoto
        ? snapshot?.placeholders.student_photo || null
        : null
      : (ctx?.studentPhotoUrl ?? null),
    courseName: snapshot?.placeholders.course_full_name || cert.courseName,
    sessionLabel: snapshot?.placeholders.academic_session || ctx?.sessionLabel || null,
    grade: cert.grade,
    instituteName:
      cert.instituteName || ctx?.instituteNameFallback || "CertiDesk Institute",
    instituteLogoUrl:
      snapshot?.placeholders.institute_logo || ctx?.instituteLogoUrl || null,
    issuedAt: cert.issuedAt,
  };
}

/**
 * Verifies a Marksheet strictly against the `marksheets` collection.
 * Never queries `certificates`.
 */
export async function verifyMarksheetPublic(
  rawId: string
): Promise<PublicMarksheetVerificationResult | null> {
  const token = normalizeVerificationToken(rawId);
  if (!token) return null;

  const db = getAdminFirestore();
  const col = db.collection("marksheets");

  let ms: StudentMarksheetRecord | undefined;

  const exactSnap = await col.where("verificationId", "==", token).limit(1).get();
  ms = exactSnap.docs[0]?.data() as StudentMarksheetRecord | undefined;

  if (!ms) {
    const upper = token.toUpperCase();
    if (upper !== token) {
      const upperSnap = await col.where("verificationId", "==", upper).limit(1).get();
      ms = upperSnap.docs[0]?.data() as StudentMarksheetRecord | undefined;
    }
  }

  if (!ms) {
    const docSnap = await col.doc(token).get();
    if (docSnap.exists) {
      ms = docSnap.data() as StudentMarksheetRecord | undefined;
    }
  }

  if (!ms) return null;

  const ctx = await fetchPublicStudentAndInstituteContext(ms.instituteId, ms.studentId);
  const isRevoked = Boolean(ms.revoked) || !ms.published;

  return {
    documentType: "marksheet",
    verificationId: ms.verificationId || ms.id,
    marksheetId: ms.id,
    status: isRevoked ? "revoked" : "issued",
    revokeReason:
      ms.revokeReason ?? (!ms.published ? "Marksheet is not published." : null),
    studentName: ms.studentName,
    studentCode: ms.studentCode,
    studentPhotoUrl: ctx.studentPhotoUrl,
    courseName: ctx.courseNameFallback || ms.examTitle,
    examTitle: ms.examTitle,
    sessionLabel: ctx.sessionLabel,
    marks: ms.marks.map((m) => ({
      subjectName: m.subjectName,
      maxMarks: m.maxMarks,
      obtainedMarks: m.obtainedMarks,
    })),
    totalMax: ms.totalMax,
    totalObtained: ms.totalObtained,
    percentage: ms.percentage,
    grade: ms.grade,
    result: ms.result,
    instituteName: ctx.instituteNameFallback || "CertiDesk Institute",
    instituteLogoUrl: ctx.instituteLogoUrl,
    issuedAt: ms.createdAt,
  };
}

/**
 * Resolves `/verify/[verificationId]` by routing `MSV_` strictly to Marksheets,
 * `VER_`/`CERT_` strictly to Certificates, and falling back cleanly for legacy IDs.
 */
export async function resolvePublicVerificationById(
  rawId: string
): Promise<PublicVerificationResult | null> {
  const token = normalizeVerificationToken(rawId);
  if (!token) return null;
  const upper = token.toUpperCase();

  if (upper.startsWith("MSV_")) {
    return verifyMarksheetPublic(token);
  }
  if (upper.startsWith("VER_") || upper.startsWith("CERT_")) {
    return verifyCertificatePublic(token);
  }

  const cert = await verifyCertificatePublic(token);
  if (cert) return cert;

  return verifyMarksheetPublic(token);
}
