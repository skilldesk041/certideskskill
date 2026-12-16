import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { getStudentUpiPaymentContext } from "@/services/student-upi.service";
import { StudentFeesClient } from "@/features/students/components/student-fees-client";

export const metadata: Metadata = {
  title: "Fee Summary",
  robots: { index: false, follow: false },
};

export default async function StudentFeesPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "student") redirect("/student/login");

  const data = await getStudentUpiPaymentContext(user);

  return (
    <StudentFeesClient
      student={data.student}
      instituteName={data.institute.name}
      initialPlans={data.plans}
      initialClaims={data.claims}
      upiSettings={data.upiSettings}
    />
  );
}
