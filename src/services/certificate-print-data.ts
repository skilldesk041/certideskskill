import "server-only";

import { institutesCollection } from "@/lib/firebase/firestore";
import type { CertificatePlaceholderValues } from "@/lib/pdf/certificate-placeholders";
import type {
  CertificateRecord,
  CourseRecord,
  StudentMarksheetRecord,
} from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

type PrintIdentity = Pick<
  CertificateRecord,
  | "instituteId"
  | "instituteName"
  | "studentName"
  | "studentCode"
  | "courseName"
  | "certificateNumber"
  | "issuedAt"
  | "grade"
  | "status"
>;

async function findPublishedResult(
  db: FirebaseFirestore.Firestore,
  student: StudentRecord,
  issuedAt: string
) {
  const results = await db
    .collection("marksheets")
    .where("studentId", "==", student.id)
    .get();
  const candidates = results.docs
    .map((doc) => doc.data() as StudentMarksheetRecord)
    .filter(
      (result) =>
        result.instituteId === student.instituteId &&
        result.published &&
        !result.revoked &&
        (result.batchName || "") === (student.batchName || "") &&
        (!result.createdAt || result.createdAt <= issuedAt) &&
        result.totalMax > 0 &&
        Number.isFinite(result.percentage) &&
        result.percentage >= 0 &&
        result.percentage <= 100
    );

  const matched = await Promise.all(
    candidates.map(async (result) => {
      // Direct marksheets are already tied to the student and have no examination document.
      if (result.examId.startsWith("DIRECT_")) return result;
      if (!student.batchId) return student.batchName ? result : undefined;
      const exam = (await db.collection("examinations").doc(result.examId).get()).data();
      return exam?.instituteId === student.instituteId &&
        exam?.batchId === student.batchId
        ? result
        : undefined;
    })
  );
  const applicable = matched.filter((result) => result !== undefined);
  return applicable.length === 1 ? applicable[0] : undefined;
}

export async function buildCertificatePrintData(
  db: FirebaseFirestore.Firestore,
  identity: PrintIdentity,
  student: StudentRecord | undefined
): Promise<CertificatePlaceholderValues> {
  const profile = student?.instituteId === identity.instituteId ? student : undefined;
  const [instituteSnap, courses, result] = await Promise.all([
    institutesCollection().doc(identity.instituteId).get(),
    db.collection("courses").where("instituteId", "==", identity.instituteId).get(),
    profile?.courseName === identity.courseName
      ? findPublishedResult(db, profile, identity.issuedAt)
      : undefined,
  ]);
  const institute = instituteSnap.data();
  const courseRows = courses.docs.map((doc) => doc.data() as CourseRecord);
  const name = identity.courseName.toLowerCase();
  const course =
    courseRows.find((item) => item.id === profile?.courseId) ??
    courseRows.find(
      (item) => item.name.toLowerCase() === name || item.code.toLowerCase() === name
    );
  const branding = institute as
    | (typeof institute & {
        address?: string;
        city?: string;
        state?: string;
        logoUrl?: string;
        directorName?: string;
        directorSignatureUrl?: string;
        authorizedSignatoryUrl?: string;
        sealUrl?: string;
        registrationNumber?: string;
      })
    | undefined;
  const address = [branding?.address, branding?.city, branding?.state]
    .filter(Boolean)
    .join(", ");

  return {
    institute_name: institute?.name ?? identity.instituteName,
    institute_logo: branding?.logoUrl ?? "",
    institute_address: address || institute?.code || identity.instituteId,
    registration_number: branding?.registrationNumber ?? institute?.code ?? "",
    issue_date: new Date(identity.issuedAt).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    student_name: identity.studentName,
    student_id: identity.studentCode,
    student_photo:
      [profile?.photoDataUrl, profile?.photoUrl]
        .map((photo) => photo?.trim())
        .find((photo) => photo && /^(data:image\/|https?:\/\/|\/(?!\/))/i.test(photo)) ??
      "",
    course_name: course?.code || identity.courseName,
    course_full_name: course?.name || identity.courseName,
    duration: course?.duration || "",
    marks: result ? `${result.totalObtained} / ${result.totalMax}` : "",
    percentage: result ? String(result.percentage) : "",
    grade: result?.grade || identity.grade,
    result: identity.status === "revoked" ? "REVOKED" : (result?.result ?? ""),
    exam_name: result?.examTitle ?? "",
    certificate_number: identity.certificateNumber,
    director_name: branding?.directorName || "Director",
    director_signature: branding?.directorSignatureUrl ?? "",
    authorized_signatory: branding?.authorizedSignatoryUrl ?? "",
    institute_seal: branding?.sealUrl ?? "",
  };
}
