import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/security/session";
import {
  getAuthorizedNielitApplication,
  saveNielitApplicationAttachment,
} from "@/services/nielit.service";
import {
  deletePrivateNielitAttachmentBestEffort,
  downloadPrivateNielitAttachment,
  uploadPrivateNielitAttachment,
} from "@/services/nielit-storage.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import type { NielitAttachmentKind } from "@/types/nielit";

function parseKind(value: string | null): NielitAttachmentKind | null {
  if (value === "formReceipt" || value === "admitCard") return value;
  return null;
}

export async function GET(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const { searchParams } = new URL(request.url);
    const applicationId = searchParams.get("applicationId")?.trim() ?? "";
    const kind = parseKind(searchParams.get("kind"));

    if (!applicationId || !kind) {
      return jsonError(400, "VALIDATION_ERROR", "applicationId and kind are required.");
    }

    const { instituteId, application } = await getAuthorizedNielitApplication(
      actor,
      applicationId,
      "students:read"
    );
    const attachment =
      kind === "formReceipt"
        ? application.formReceiptAttachment
        : application.admitCardAttachment;

    if (!attachment) {
      return jsonError(404, "ATTACHMENT_NOT_FOUND", "No attachment uploaded yet.");
    }

    const { buffer, contentType, fileName } = await downloadPrivateNielitAttachment({
      instituteId,
      attachment,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("institute");
    const formData = await request.formData();
    const applicationId = String(formData.get("applicationId") ?? "").trim();
    const kind = parseKind(String(formData.get("kind") ?? ""));
    const file = formData.get("file");

    if (!applicationId || !kind || !(file instanceof File)) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        "applicationId, kind, and file are required."
      );
    }

    const { instituteId, application } = await getAuthorizedNielitApplication(
      actor,
      applicationId,
      "students:write"
    );
    const previousAttachment =
      kind === "formReceipt"
        ? application.formReceiptAttachment
        : application.admitCardAttachment;

    const arrayBuffer = await file.arrayBuffer();
    const meta = await uploadPrivateNielitAttachment({
      instituteId,
      studentId: application.studentId,
      applicationId,
      kind,
      fileName: file.name,
      contentType: file.type,
      buffer: Buffer.from(arrayBuffer),
    });

    const updated = await saveNielitApplicationAttachment(
      actor,
      applicationId,
      kind,
      meta
    );

    if (previousAttachment) {
      await deletePrivateNielitAttachmentBestEffort(instituteId, previousAttachment);
    }

    return jsonOk({ application: updated, attachment: meta });
  } catch (error) {
    return handleApiError(error);
  }
}
