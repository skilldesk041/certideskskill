import "server-only";

import { institutesCollection } from "@/lib/firebase/firestore";
import {
  resolveApprovedPlaceholders,
  type CertificatePlaceholderValues,
} from "@/lib/pdf/certificate-placeholders";
import type {
  CertificateRecord,
  CourseRecord,
  StudentMarksheetRecord,
} from "@/types/academic";
import type { InstituteRecord, StudentRecord } from "@/types/domain";
import type { InstituteSettingsRecord } from "./institute-ops.service";
import type { CertificateBranding } from "@/lib/validation/certificate-branding";
import type { CertificateTemplateRecord } from "@/types/templates";

export interface CertificatePrintSnapshot {
  instituteId: string;
  template: CertificateTemplateRecord;
  placeholders: CertificatePlaceholderValues;
  verifyUrl: string;
}

export const CERTIFICATE_PRINT_SNAPSHOTS = "certificate_print_snapshots";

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
        Number.isFinite(result.totalMax) &&
        result.totalMax > 0 &&
        Number.isFinite(result.totalObtained) &&
        result.totalObtained >= 0 &&
        result.totalObtained <= result.totalMax &&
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
  student: StudentRecord | undefined,
  options?: {
    institute?: InstituteRecord | undefined;
    verifyUrl: string;
    onBranding?: (branding: CertificateBranding) => void;
  }
): Promise<CertificatePlaceholderValues> {
  const profile = student?.instituteId === identity.instituteId ? student : undefined;
  const [institute, course, result, settings] = await Promise.all([
    options?.institute ??
      institutesCollection()
        .doc(identity.instituteId)
        .get()
        .then((snap) => snap.data()),
    (async () => {
      if (options && profile?.courseId) {
        const assigned = (
          await db.collection("courses").doc(profile.courseId).get()
        ).data() as CourseRecord | undefined;
        if (assigned?.instituteId === identity.instituteId) return assigned;
      }
      const courses = await db
        .collection("courses")
        .where("instituteId", "==", identity.instituteId)
        .get();
      const rows = courses.docs.map((doc) => doc.data() as CourseRecord);
      const name = identity.courseName.toLowerCase();
      return (
        rows.find((item) => item.id === profile?.courseId) ??
        rows.find(
          (item) => item.name.toLowerCase() === name || item.code.toLowerCase() === name
        )
      );
    })(),
    profile?.courseName === identity.courseName
      ? findPublishedResult(db, profile, identity.issuedAt)
      : undefined,
    options
      ? db
          .collection("institute_settings")
          .doc(identity.instituteId)
          .get()
          .then((snapshot) => snapshot.data() as InstituteSettingsRecord | undefined)
      : undefined,
  ]);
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

  const values: CertificatePlaceholderValues = {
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
  if (!options) return values;
  const preferences = settings?.certificateBranding ?? {};
  options.onBranding?.(preferences);
  const formatDate = (value: string | undefined) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
      ? ""
      : date.toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        });
  };
  const start = formatDate(profile?.sessionFromDate || profile?.admissionDate);
  const end = formatDate(profile?.sessionToDate);
  const years =
    start && end
      ? [...new Set([start.slice(-4), end.slice(-4)])].join(" – ")
      : (settings?.academicYear ?? "");
  const parent =
    (
      profile as (StudentRecord & { fatherName?: string }) | undefined
    )?.fatherName?.trim() || profile?.motherName?.trim();
  const guardian = profile?.guardianName?.trim();
  const relation =
    profile?.gender === "male"
      ? "Son of"
      : profile?.gender === "female"
        ? "Daughter of"
        : "Child of";
  const person = parent
    ? `${relation} ${parent}`
    : guardian
      ? `Guardian: ${guardian}`
      : "";
  const enrollment = (
    profile as (StudentRecord & { enrollmentNumber?: string }) | undefined
  )?.enrollmentNumber?.trim();
  const identifier = enrollment
    ? `Enrollment No. ${enrollment}`
    : identity.studentCode
      ? `Student ID ${identity.studentCode}`
      : "";
  const details = [person, identifier].filter(Boolean).join(", ");
  const instituteName = values.institute_name || identity.instituteName;
  const courseName = values.course_full_name || identity.courseName;
  const courseCode = course?.code?.trim() ?? "";
  const duration =
    course?.duration?.trim() ||
    (course?.durationMonths ? `${course.durationMonths} months` : "");
  const assessment = result
    ? `The published assessment records ${result.percentage}%${result.grade ? ` with Grade ${result.grade}` : ""}.`
    : "";
  const resolved: CertificatePlaceholderValues = {
    ...values,
    institute_logo: preferences.logo ?? values.institute_logo ?? "",
    institute_address: address,
    institute_subtitle: preferences.subtitle ?? "",
    institute_contact: [address, preferences.website, institute?.phone]
      .filter(Boolean)
      .join(" · "),
    registration_number:
      preferences.registrationNumber ||
      branding?.registrationNumber ||
      institute?.code ||
      "",
    institute_registration_number:
      preferences.registrationNumber ||
      branding?.registrationNumber ||
      institute?.code ||
      "",
    udyam_number: preferences.udyamNumber ?? "",
    iso_certification:
      preferences.isoVerified === true ? (preferences.isoDetails ?? "") : "",
    certificate_title: preferences.title || "CERTIFICATE OF COMPLETION",
    father_name: parent ?? guardian ?? "",
    enrollment_number: enrollment ?? "",
    course_code: courseCode,
    course_duration: duration,
    course_display_name:
      courseCode && courseCode !== courseName
        ? `${courseName} (${courseCode})`
        : courseName,
    course_start_date: start,
    course_end_date: end,
    course_period_statement: `Conducted by ${instituteName}${start && end ? ` during the period from ${start} to ${end}` : ""}.`,
    assessment_statement: assessment,
    maximum_marks: result ? String(result.totalMax) : "",
    marks_obtained: result ? String(result.totalObtained) : "",
    academic_session: years,
    grade: result?.grade ?? "",
    director_name: preferences.directorName ?? branding?.directorName ?? "",
    director_designation:
      preferences.directorTitle ||
      (preferences.directorName || preferences.directorSignature ? "Director" : ""),
    director_signature: preferences.directorSignature ?? values.director_signature ?? "",
    authorized_signatory:
      preferences.authorizedSignature ?? values.authorized_signatory ?? "",
    signatory_name: settings?.certificateSignatoryName ?? "",
    signatory_designation: settings?.certificateSignatoryTitle ?? "",
    footer_tagline: preferences.footerTagline ?? "",
    verification_url: options.verifyUrl,
  };
  resolved.certificate_statement = preferences.statement
    ? resolveApprovedPlaceholders(preferences.statement, {
        ...resolved,
        institute_logo: "",
        student_photo: "",
        director_signature: "",
        authorized_signatory: "",
        institute_seal: "",
      })
    : `${details ? `${details}, has` : "Has"} successfully completed the ${duration ? `${duration} ` : ""}training programme in`;
  return resolved;
}
