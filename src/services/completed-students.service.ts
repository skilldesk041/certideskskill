import "server-only";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import type { SessionUser } from "@/types/auth";
import type { StudentRecord } from "@/types/domain";

export type CompletedStudentsTab = "completed" | "duration-ended" | "certificate-only";

export async function listCompletedStudents(
  actor: SessionUser,
  tab: CompletedStudentsTab
) {
  if (!hasStaffPermission(actor, "students:read")) {
    throw new AuthError(403, "FORBIDDEN", "Missing students:read permission.");
  }
  const { id: instituteId } = await resolveAuthorizedInstitute(actor);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
    new Date()
  );
  const base = studentsCollection().where("instituteId", "==", instituteId);
  const candidates =
    tab === "duration-ended"
      ? base
      : tab === "certificate-only"
        ? base.where("studentType", "==", "certificate_only")
        : base.where("status", "==", "completed");
  const snapshot = await candidates
    .select(
      "fullName",
      "studentCode",
      "courseName",
      "batchName",
      "sessionToDate",
      "completionDate",
      "status",
      "studentType",
      "seatRetained",
      "deletedAt"
    )
    .get();
  const students = snapshot.docs
    .map((doc) => ({
      ...(doc.data() as Pick<
        StudentRecord,
        | "fullName"
        | "studentCode"
        | "courseName"
        | "batchName"
        | "sessionToDate"
        | "completionDate"
        | "status"
        | "studentType"
        | "seatRetained"
        | "deletedAt"
      >),
      id: doc.id,
    }))
    .filter((student) => !student.deletedAt && student.status !== "deleted")
    .filter((student) => {
      if (tab === "certificate-only") return student.studentType === "certificate_only";
      if (tab === "duration-ended") {
        const endDate = (student.sessionToDate ?? "").slice(0, 10);
        return (
          student.status !== "completed" &&
          /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
          endDate < today
        );
      }
      return true;
    })
    .sort(
      (a, b) =>
        (b.completionDate || b.sessionToDate || "").localeCompare(
          a.completionDate || a.sessionToDate || ""
        ) || a.fullName.localeCompare(b.fullName)
    );

  const pending = new Map<string, number>();
  const issued = new Set<string>();
  const canReadFees = hasStaffPermission(actor, "fees:read");
  const canReadCertificates = hasStaffPermission(actor, "certificates:read");
  const db = getAdminFirestore();
  for (let start = 0; start < students.length; start += 30) {
    const ids = students.slice(start, start + 30).map(({ id }) => id);
    const scoped = (collection: string) =>
      db
        .collection(collection)
        .where("instituteId", "==", instituteId)
        .where("studentId", "in", ids);
    const [plans, certificates] = await Promise.all([
      canReadFees
        ? scoped("student_fee_plans").select("studentId", "pendingPaise").get()
        : null,
      canReadCertificates
        ? scoped("certificates").where("status", "==", "issued").select("studentId").get()
        : null,
    ]);
    for (const doc of plans?.docs ?? []) {
      const { studentId, pendingPaise } = doc.data();
      pending.set(
        studentId,
        (pending.get(studentId) ?? 0) + Math.max(0, pendingPaise ?? 0)
      );
    }
    for (const doc of certificates?.docs ?? []) issued.add(doc.data().studentId);
  }
  return students.map(
    ({
      id,
      fullName,
      studentCode,
      courseName,
      batchName,
      sessionToDate,
      completionDate,
      status,
      studentType,
      seatRetained,
    }) => ({
      id,
      fullName,
      studentCode,
      courseName,
      batchName,
      sessionToDate,
      completionDate,
      status,
      studentType: studentType ?? "regular",
      seatRetained: seatRetained ?? null,
      pendingPaise: canReadFees ? (pending.get(id) ?? 0) : null,
      certificateIssued: canReadCertificates ? issued.has(id) : null,
    })
  );
}
