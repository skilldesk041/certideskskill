import { requireSessionUser } from "@/lib/security/session";
import { studentsCollection } from "@/lib/firebase/firestore";
import { handleApiError, jsonOk } from "@/lib/utils/api-response";

export async function POST() {
  try {
    const actor = await requireSessionUser("student");
    if (!actor.studentId) {
      return jsonOk({ completed: false });
    }
    const now = new Date().toISOString();
    await studentsCollection().doc(actor.studentId).update({
      welcomeOnboardingCompleted: true,
      welcomeOnboardingCompletedAt: now,
      updatedAt: now,
    });
    return jsonOk({ completed: true, completedAt: now });
  } catch (error) {
    return handleApiError(error);
  }
}
