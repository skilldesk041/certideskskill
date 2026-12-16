import { NextRequest } from "next/server";
import { z } from "zod";
import { createWebsiteInquiry } from "@/services/website-inquiry.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const publicInquirySchema = z.object({
  name: z.string().trim().max(120).optional().default("Visitor"),
  email: z.string().trim().email("Valid email address is required.").max(180),
  message: z.string().trim().min(2, "Message is required.").max(3000),
});

export async function POST(request: NextRequest) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const parsed = publicInquirySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid inquiry payload."
      );
    }
    const inquiry = await createWebsiteInquiry(parsed.data);
    return jsonOk({ inquiry }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
