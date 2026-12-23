import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import { nielitApplicationUpdateSchema } from "@/lib/validation/nielit";
import {
  deleteNielitApplication,
  updateNielitApplication,
} from "@/services/nielit.service";
import { deletePrivateNielitAttachmentBestEffort } from "@/services/nielit-storage.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ applicationId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { applicationId } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const parsed = nielitApplicationUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid application update payload."
      );
    }

    const application = await updateNielitApplication(actor, applicationId, parsed.data);
    return jsonOk({ application });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ applicationId: string }> }
) {
  try {
    const actor = await requireSessionUser("institute");
    const { applicationId } = await context.params;
    const deleted = await deleteNielitApplication(actor, applicationId);
    await Promise.all([
      deletePrivateNielitAttachmentBestEffort(
        deleted.instituteId,
        deleted.formReceiptAttachment
      ),
      deletePrivateNielitAttachmentBestEffort(
        deleted.instituteId,
        deleted.admitCardAttachment
      ),
    ]);
    return jsonOk({ deletedId: deleted.id });
  } catch (error) {
    return handleApiError(error);
  }
}
