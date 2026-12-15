import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  getInstituteFinanceOverview,
  refundInstituteFee,
} from "@/services/institute-finance.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const refundSchema = z.object({
  paymentId: z.string().min(1),
  amountRupees: z.coerce.number().positive(),
  reason: z.string().trim().min(5).max(200),
  method: z.enum(["cash", "upi", "bank_transfer", "card", "razorpay", "other"]),
});

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser();
    const studentId = request.nextUrl.searchParams.get("studentId")?.trim();
    const overview = await getInstituteFinanceOverview(actor);
    const payments = studentId
      ? overview.payments.filter((p) => p.studentId === studentId)
      : overview.payments;
    return jsonOk({ payments });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser();
    const body: unknown = await request.json().catch(() => null);
    const parsed = refundSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid refund payload."
      );
    }
    const refund = await refundInstituteFee(actor, parsed.data);
    return jsonOk({ refund }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
