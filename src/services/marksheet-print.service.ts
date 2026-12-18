import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import type { CourseRecord } from "@/types/academic";
import type { InstituteRecord, StudentRecord } from "@/types/domain";
import type { InstituteSettingsRecord } from "./institute-ops.service";

export async function assignedMarksheetCourse(student: StudentRecord) {
  const courses = getAdminFirestore().collection("courses");
  if (student.courseId) {
    const record = (await courses.doc(student.courseId).get()).data() as
      CourseRecord | undefined;
    return record?.instituteId === student.instituteId ? record : undefined;
  }
  const results = await courses.where("instituteId", "==", student.instituteId).get();
  const name = student.courseName.trim().toLowerCase();
  const matches = results.docs
    .map((doc) => doc.data() as CourseRecord)
    .filter(
      (row) =>
        row.name.trim().toLowerCase() === name || row.code.trim().toLowerCase() === name
    );
  return matches.length === 1 ? matches[0] : undefined;
}

export async function marksheetPrintDetails(
  institute: InstituteRecord,
  student: StudentRecord,
  course?: CourseRecord,
  examDate?: string
) {
  const settings = (
    await getAdminFirestore().collection("institute_settings").doc(institute.id).get()
  ).data() as InstituteSettingsRecord | undefined;
  const branding = settings?.certificateBranding;
  const profile = student as StudentRecord & {
    fatherName?: string;
    enrollmentNumber?: string;
    rollNumber?: string;
  };
  const identity = institute as InstituteRecord & { logoUrl?: string };
  const session = [
    student.sessionFromDate?.slice(0, 4),
    student.sessionToDate?.slice(0, 4),
  ].filter(Boolean);
  return {
    institute_name: institute.name,
    institute_address: institute.address || "",
    institute_contact: [branding?.website, institute.phone].filter(Boolean).join(" · "),
    institute_logo: branding?.logo || identity.logoUrl || "",
    udyam_number: branding?.udyamNumber || "",
    registration_number: branding?.registrationNumber || "",
    iso_certification: branding?.isoVerified ? branding.isoDetails || "" : "",
    student_photo: student.photoUrl || student.photoDataUrl || "",
    father_name: profile.fatherName || "",
    enrollment_number: profile.enrollmentNumber || "",
    roll_number: profile.rollNumber || "",
    course_name: course?.name || student.courseName,
    course_duration: course?.duration || "",
    exam_date: examDate || "",
    academic_session: [...new Set(session)].join("–") || settings?.academicYear || "",
    director_name: branding?.directorName || "",
    director_signature: branding?.directorSignature || "",
    authorized_signatory: branding?.authorizedSignature || "",
    signatory_name: settings?.certificateSignatoryName || "",
  };
}
