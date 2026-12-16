import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  getStudentUpiPaymentContext,
  submitStudentUpiClaim,
} from "@/services/student-upi.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const submitUpiClaimSchema = z.object({
  feePlanId: z.string().trim().min(3),
  paymentScope: z.enum(["full", "partial"]),
  amountRupees: z.number().nonnegative(),
  utrNumber: z.string().trim().min(6, "Enter valid UPI Transaction ID / UTR.").max(40),
  paymentDate: z.string().trim().min(8).max(20),
  note: z.string().trim().max(300).optional(),
});

export async function GET() {
  try {
    const actor = await requireSessionUser("student");
    const data = await getStudentUpiPaymentContext(actor);
    return jsonOk(data);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("student");
    const body: unknown = await request.json().catch(() => null);
    const parsed = submitUpiClaimSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid UPI payment claim."
      );
    }
    const claim = await submitStudentUpiClaim(actor, parsed.data);
    return jsonOk({ claim }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
