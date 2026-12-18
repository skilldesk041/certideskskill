import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError } from "@/lib/utils/api-response";
import { buildCertificatePrintData } from "@/services/certificate-print-data";
import { getServerEnv } from "@/config/env.server";
import { ROYAL_ACADEMIC_KEY } from "@/lib/pdf/royal-academic";

export async function GET(request: NextRequest) {
  try {
    await requireSessionUser("super_admin");
    const code = request.nextUrl.searchParams.get("code")?.trim();
    if (!code || code.length > 80) {
      return jsonError(400, "STUDENT_CODE_REQUIRED", "Enter a valid student code.");
    }
    const matches = await studentsCollection()
      .where("studentCode", "==", code.toUpperCase())
      .limit(2)
      .get();
    const student = matches.docs.length === 1 ? matches.docs[0]?.data() : undefined;
    if (!student || student.deletedAt) {
      return jsonError(
        404,
        "STUDENT_NOT_FOUND",
        "No unique active profile found for this student code."
      );
    }
    const placeholders = await buildCertificatePrintData(
      getAdminFirestore(),
      {
        instituteId: student.instituteId,
        instituteName: "",
        studentName: student.fullName,
        studentCode: student.studentCode,
        courseName: student.courseName,
        certificateNumber: "PREVIEW",
        issuedAt: new Date().toISOString(),
        grade: "",
        status: "issued",
      },
      student,
      request.nextUrl.searchParams.get("template") === ROYAL_ACADEMIC_KEY
        ? {
            verifyUrl: `${getServerEnv().APP_BASE_URL.replace(/\/+$/, "")}/verify/certificate/DEMO`,
          }
        : undefined
    );
    return NextResponse.json(
      { ok: true, data: placeholders },
      {
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
