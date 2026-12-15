import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { listStudentAssignedExams } from "@/services/online-exam.service";
import { StudentOnlineExamsClient } from "@/features/exams/components/student-online-exams-client";

export default async function StudentOnlineExamsPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "student") redirect("/login/student");

  const data = await listStudentAssignedExams(user);

  return (
    <StudentOnlineExamsClient
      exams={data.exams}
      attempts={data.attempts}
      declaredResults={data.declaredResults}
    />
  );
}
