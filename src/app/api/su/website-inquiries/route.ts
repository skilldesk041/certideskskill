import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  listWebsiteInquiries,
  updateWebsiteInquiryStatus,
} from "@/services/website-inquiry.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

const updateSchema = z.object({
  id: z.string().trim().min(3),
  status: z.enum(["new", "reviewed", "replied"]),
});

export async function GET() {
  try {
    const actor = await requireSessionUser("super_admin");
    const inquiries = await listWebsiteInquiries(actor);
    return jsonOk({ inquiries });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid inquiry update."
      );
    }
    const inquiry = await updateWebsiteInquiryStatus(actor, parsed.data);
    return jsonOk({ inquiry });
  } catch (error) {
    return handleApiError(error);
  }
}
