import "server-only";
import { getStorage } from "firebase-admin/storage";
import { getAdminApp } from "@/lib/firebase/admin";
import {
  ALLOWED_NIELIT_ATTACHMENT_MIME_TYPES,
  MAX_NIELIT_ATTACHMENT_BYTES,
} from "@/lib/nielit/constants";
import { AuthError } from "@/lib/security/session";
import { generateId } from "@/lib/utils/ids";
import type { NielitAttachmentKind, NielitAttachmentMeta } from "@/types/nielit";

const EXT_BY_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function resolvePrivateBucket() {
  const bucketName =
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim();

  if (!bucketName) {
    throw new AuthError(
      503,
      "STORAGE_NOT_CONFIGURED",
      "Private attachment storage bucket is not configured."
    );
  }

  return getStorage(getAdminApp()).bucket(bucketName);
}

function sanitizeFileName(name: string): string {
  const base = name
    .replace(/[/\\]/g, "_")
    .replace(/[^a-zA-Z0-9._\- ]/g, "")
    .trim();
  return base.slice(0, 120) || "attachment";
}

export async function uploadPrivateNielitAttachment(params: {
  instituteId: string;
  studentId: string;
  applicationId: string;
  kind: NielitAttachmentKind;
  fileName: string;
  contentType: string;
  buffer: Buffer;
}): Promise<NielitAttachmentMeta> {
  const { instituteId, studentId, applicationId, kind, fileName, contentType, buffer } =
    params;

  if (
    !ALLOWED_NIELIT_ATTACHMENT_MIME_TYPES.includes(
      contentType as (typeof ALLOWED_NIELIT_ATTACHMENT_MIME_TYPES)[number]
    )
  ) {
    throw new AuthError(
      400,
      "INVALID_FILE_TYPE",
      "Only PDF, JPG, PNG, and WEBP files are allowed."
    );
  }

  if (buffer.byteLength === 0 || buffer.byteLength > MAX_NIELIT_ATTACHMENT_BYTES) {
    throw new AuthError(
      400,
      "INVALID_FILE_SIZE",
      "File must be non-empty and no larger than 5 MB."
    );
  }

  const ext = EXT_BY_MIME[contentType] ?? "bin";
  const fileId = generateId("NAT");
  const path = `private/nielit/${instituteId}/${studentId}/${applicationId}/${kind}-${fileId}.${ext}`;
  const bucket = resolvePrivateBucket();
  const file = bucket.file(path);

  await file.save(buffer, {
    resumable: false,
    public: false,
    contentType,
    metadata: {
      cacheControl: "private, no-store",
      metadata: {
        instituteId,
        studentId,
        applicationId,
        kind,
        originalName: sanitizeFileName(fileName),
      },
    },
  });

  return {
    path,
    name: sanitizeFileName(fileName),
    contentType,
    sizeBytes: buffer.byteLength,
    uploadedAt: new Date().toISOString(),
  };
}

export async function downloadPrivateNielitAttachment(params: {
  instituteId: string;
  attachment: NielitAttachmentMeta;
}): Promise<{ buffer: Buffer; contentType: string; fileName: string }> {
  const { instituteId, attachment } = params;
  const expectedPrefix = `private/nielit/${instituteId}/`;
  if (!attachment.path.startsWith(expectedPrefix)) {
    throw new AuthError(403, "FORBIDDEN", "Attachment access denied.");
  }

  const bucket = resolvePrivateBucket();
  const file = bucket.file(attachment.path);
  const [exists] = await file.exists();
  if (!exists) {
    throw new AuthError(404, "ATTACHMENT_NOT_FOUND", "Attachment file not found.");
  }

  const [buffer] = await file.download();
  return {
    buffer,
    contentType: attachment.contentType || "application/octet-stream",
    fileName: sanitizeFileName(attachment.name),
  };
}

export async function deletePrivateNielitAttachmentBestEffort(
  instituteId: string,
  attachment: NielitAttachmentMeta | null | undefined
): Promise<void> {
  if (!attachment?.path) return;
  const expectedPrefix = `private/nielit/${instituteId}/`;
  if (!attachment.path.startsWith(expectedPrefix)) return;
  try {
    const bucket = resolvePrivateBucket();
    await bucket.file(attachment.path).delete({ ignoreNotFound: true });
  } catch {
    // Non-fatal cleanup
  }
}
