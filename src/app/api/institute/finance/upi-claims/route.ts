import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  listInstituteUpiClaims,
  reviewInstituteUpiClaim,
} from "@/services/student-upi.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const reviewClaimSchema = z.object({
  claimId: z.string().trim().min(3),
  action: z.enum(["approve", "reject"]),
  rejectionReason: z.string().trim().max(300).optional(),
});

export async function GET() {
  try {
    const actor = await requireSessionUser("institute");
    const claims = await listInstituteUpiClaims(actor);
    return jsonOk({ claims });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = reviewClaimSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid review payload."
      );
    }
    const result = await reviewInstituteUpiClaim(actor, parsed.data);
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
