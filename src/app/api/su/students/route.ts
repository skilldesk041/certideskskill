import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { studentsCollection } from "@/lib/firebase/firestore";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    await requireSessionUser("super_admin");
    const { searchParams } = new URL(request.url);
    const limitParam = Number(searchParams.get("limit") ?? "25");
    const limit = Math.max(
      1,
      Math.min(100, Number.isFinite(limitParam) ? limitParam : 25)
    );

    const snap = await studentsCollection().limit(limit).get();
    const students = snap.docs.map((doc) => {
      const s = doc.data();
      return {
        id: s.id,
        fullName: s.fullName,
        studentCode: s.studentCode,
        courseName: s.courseName,
        batchName: s.batchName,
        instituteId: s.instituteId,
      };
    });

    return jsonOk({ students });
  } catch (error) {
    return handleApiError(error);
  }
}
