import { NextRequest } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { getServerEnv } from "@/config/env.server";
import { AuthError, requireSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import {
  getLegacyCertificateTemplate,
  getCertificateTemplateById,
} from "@/services/template-studio.service";
import {
  renderBulkCertificatesPdfBuffer,
  renderCertificatePdfBuffer,
} from "@/lib/pdf/renderer";
import { buildCertificateDownloadFilename } from "@/lib/pdf/certificate-placeholders";
import { validateCertificateBeforeExport } from "@/lib/pdf/certificate-validation";
import { handleApiError, jsonError } from "@/lib/utils/api-response";
import {
  buildCertificatePrintData,
  CERTIFICATE_PRINT_SNAPSHOTS,
  type CertificatePrintSnapshot,
} from "@/services/certificate-print-data";
import { ROYAL_ACADEMIC_KEY } from "@/lib/pdf/royal-academic";
import type { CertificateRecord } from "@/types/academic";
import { certificatePressSchema } from "@/lib/pdf/certificate-press-options";
import {
  exportCertificatePress,
  getCertificatePressCapabilities,
} from "@/lib/pdf/certificate-press";
import { recordAuditLog } from "@/services/audit.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser();
    if (actor.role !== "student" && !hasStaffPermission(actor, "certificates:read")) {
      return jsonError(403, "FORBIDDEN", "Missing certificates:read permission.");
    }
    const search = request.nextUrl.searchParams;
    const pressMode = search.get("press");
    if (pressMode && actor.role !== "institute_admin" && actor.role !== "super_admin") {
      return jsonError(
        403,
        "FORBIDDEN",
        "Professional print export requires an Institute Admin."
      );
    }
    if (pressMode === "capabilities")
      return Response.json(getCertificatePressCapabilities(), {
        headers: { "Cache-Control": "no-store" },
      });
    const options = pressMode
      ? certificatePressSchema.safeParse(Object.fromEntries(search))
      : undefined;
    if (options && !options.success)
      return jsonError(
        400,
        "INVALID_PRINT_OPTIONS",
        "Select a supported print format and valid print settings."
      );
    const exportOptions = options?.success ? options.data : undefined;
    const { id } = await context.params;
    const db = getAdminFirestore();
    const bulkIdsParam = request.nextUrl.searchParams.get("bulkIds");
    const baseUrl = getServerEnv().APP_BASE_URL.replace(/\/+$/, "");
    let legacyTemplate: ReturnType<typeof getLegacyCertificateTemplate> | undefined;
    const buildPrintItem = async (cert: CertificateRecord) => {
      if (cert.templateVersion || cert.templateId === ROYAL_ACADEMIC_KEY) {
        const snapshot = (
          await db.collection(CERTIFICATE_PRINT_SNAPSHOTS).doc(cert.id).get()
        ).data() as CertificatePrintSnapshot | undefined;
        if (!snapshot || snapshot.instituteId !== cert.instituteId) {
          throw new AuthError(
            409,
            "CERTIFICATE_SNAPSHOT_MISSING",
            "The saved certificate print data is unavailable."
          );
        }
        return {
          verifyUrl: snapshot.verifyUrl,
          placeholders: snapshot.placeholders,
          template:
            cert.status === "revoked"
              ? { ...snapshot.template, watermarkText: "REVOKED", watermarkOpacity: 0.24 }
              : snapshot.template,
        };
      }
      const [template, student] = await Promise.all([
        !cert.templateId || ["classic", "modern", "merit"].includes(cert.templateId)
          ? (legacyTemplate ??= getLegacyCertificateTemplate())
          : getCertificateTemplateById(cert.templateId),
        studentsCollection().doc(cert.studentId).get(),
      ]);
      return {
        template,
        placeholders: await buildCertificatePrintData(db, cert, student.data()),
        verifyUrl: `${baseUrl}/verify/certificate/${encodeURIComponent(cert.verificationId)}`,
      };
    };
    const pressItem = (
      item: Awaited<ReturnType<typeof buildPrintItem>>,
      cert: CertificateRecord
    ) => ({
      ...item,
      filename: buildCertificateDownloadFilename({
        instituteName: item.placeholders.institute_name || cert.instituteName,
        courseName: item.placeholders.course_name || cert.courseName,
        studentName: cert.studentName,
      }),
    });
    const pressResponse = async (
      items: ReturnType<typeof pressItem>[],
      bulk: boolean,
      instituteId: string | null
    ) => {
      const file = await exportCertificatePress(items, exportOptions!, bulk);
      await recordAuditLog({
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId,
        targetId: bulk ? null : id,
        metadata: {
          certificatePrintExport: exportOptions!.format,
          certificateCount: items.length,
          profile: exportOptions!.colorProfile,
        },
      });
      return new Response(Buffer.from(file.bytes), {
        headers: {
          "Content-Type": file.mime,
          "Content-Disposition": `attachment; filename="${file.name}"`,
          "Cache-Control": "no-store",
          "X-Print-Warnings": encodeURIComponent(
            JSON.stringify(file.warnings.slice(0, 12))
          ),
        },
      });
    };

    if (bulkIdsParam && actor.role !== "student") {
      const ids = [
        ...new Set(
          bulkIdsParam
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        ),
      ];
      if (
        exportOptions &&
        (ids.length === 0 ||
          ids.length > 50 ||
          ids.some((value) => !/^[a-z\d_-]{1,120}$/i.test(value)))
      ) {
        return jsonError(400, "INVALID_BATCH", "Select up to 50 valid certificate IDs.");
      }
      const institute =
        actor.role === "super_admin" ? null : await resolveAuthorizedInstitute(actor);

      const items = [];
      const references = ids
        .slice(0, 50)
        .map((certId) => db.collection("certificates").doc(certId));
      const snapshots = references.length ? await db.getAll(...references) : [];
      for (const snap of snapshots) {
        const cert = snap.data() as CertificateRecord | undefined;
        if (!snap.exists || !cert || (institute && cert.instituteId !== institute.id)) {
          if (exportOptions)
            return jsonError(
              404,
              "CERTIFICATE_NOT_FOUND",
              "One or more selected certificates are unavailable."
            );
          continue;
        }
        items.push(pressItem(await buildPrintItem(cert), cert));
      }

      if (items.length === 0) {
        return jsonError(404, "CERTIFICATES_NOT_FOUND", "No valid certificates found.");
      }

      if (exportOptions) {
        for (const item of items) {
          const validation = validateCertificateBeforeExport(item);
          if (!validation.valid)
            return jsonError(
              400,
              "CERTIFICATE_VALIDATION_FAILED",
              validation.errors.join(" ")
            );
        }
        return await pressResponse(items, true, institute?.id ?? null);
      }
      const bulkBytes = await renderBulkCertificatesPdfBuffer(items);
      return new Response(Buffer.from(bulkBytes), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="Bulk_Certificates_${items.length}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const snap = await db.collection("certificates").doc(id).get();
    const cert = snap.data() as CertificateRecord | undefined;

    if (!snap.exists || !cert) {
      return jsonError(404, "CERTIFICATE_NOT_FOUND", "Certificate not found.");
    }

    if (actor.role === "student") {
      if (cert.studentId !== actor.studentId || cert.instituteId !== actor.instituteId) {
        return jsonError(403, "FORBIDDEN", "Access denied.");
      }
    } else if (actor.role !== "super_admin") {
      const institute = await resolveAuthorizedInstitute(actor);
      if (cert.instituteId !== institute.id) {
        return jsonError(403, "FORBIDDEN", "Cross-institute access denied.");
      }
    }

    const item = await buildPrintItem(cert);
    const { template, placeholders, verifyUrl } = item;

    const validation = validateCertificateBeforeExport(item);
    if (!validation.valid) {
      return jsonError(400, "CERTIFICATE_VALIDATION_FAILED", validation.errors.join(" "));
    }
    if (exportOptions)
      return await pressResponse([pressItem(item, cert)], false, cert.instituteId);

    const filename = buildCertificateDownloadFilename({
      instituteName: placeholders.institute_name || cert.instituteName,
      courseName: placeholders.course_name || cert.courseName,
      studentName: cert.studentName,
    });

    const format = request.nextUrl.searchParams.get("format");
    if (format === "html") {
      const QRCode = (await import("qrcode")).default;
      const { buildCertificateDocumentHtml } = await import("@/lib/pdf/certificate-html");
      const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
        width: 480,
        margin: 4,
      });
      const html = buildCertificateDocumentHtml({
        template,
        placeholders,
        qrDataUrl,
      }).replace(
        "</body>",
        `<script>window.addEventListener("load", () => { Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]).then(() => setTimeout(() => window.print(), 200)); });</script></body>`
      );
      return new Response(html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    const pdfBytes = await renderCertificatePdfBuffer(item);
    const download = request.nextUrl.searchParams.get("download") === "1";

    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
