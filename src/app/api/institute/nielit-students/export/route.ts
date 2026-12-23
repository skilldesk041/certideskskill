import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { nielitListQuerySchema } from "@/lib/validation/nielit";
import { exportNielitStudentsExcel } from "@/services/nielit.service";
import { handleApiError, jsonError } from "@/lib/utils/api-response";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const raw = Object.fromEntries(searchParams.entries());
    const parsed = nielitListQuerySchema.safeParse(raw);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid export parameters."
      );
    }

    const { buffer, filename } = await exportNielitStudentsExcel(actor, parsed.data);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
