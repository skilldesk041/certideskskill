import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import {
  createInquiry,
  listInquiries,
  updateInquiry,
} from "@/services/inquiry.service";

const createInquirySchema = z.object({
  studentName: z.string().trim().min(2, "Student name is required.").max(100),
  phone: z.string().trim().min(8, "Valid phone number is required.").max(20),
  email: z.string().trim().email().optional().or(z.literal("")),
  courseInterest: z.string().trim().max(150).optional(),
  source: z.string().trim().max(60).optional(),
  followUpDate: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(500).optional(),
});

const updateInquirySchema = z.object({
  id: z.string().trim().min(1),
  status: z
    .enum(["new", "contacted", "follow_up", "converted", "lost"])
    .optional(),
  followUpDate: z.string().trim().max(20).optional(),
  followUpNote: z.string().trim().max(500).optional(),
});

export async function GET() {
  try {
    const actor = await requireSessionUser("institute");
    const inquiries = await listInquiries(actor);
    return jsonOk({ inquiries });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = createInquirySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid inquiry payload."
      );
    }
    const inquiry = await createInquiry(actor, parsed.data);
    return jsonOk({ inquiry }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const body: unknown = await request.json().catch(() => null);
    const parsed = updateInquirySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid inquiry update payload."
      );
    }
    const inquiry = await updateInquiry(actor, parsed.data);
    return jsonOk({ inquiry });
  } catch (error) {
    return handleApiError(error);
  }
}
