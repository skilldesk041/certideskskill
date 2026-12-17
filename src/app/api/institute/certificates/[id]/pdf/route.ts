import { NextRequest } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { studentsCollection } from "@/lib/firebase/firestore";
import { getServerEnv } from "@/config/env.server";
import { requireSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import {
  getActiveCertificateTemplate,
  getCertificateTemplateById,
} from "@/services/template-studio.service";
import {
  renderBulkCertificatesPdfBuffer,
  renderCertificatePdfBuffer,
} from "@/lib/pdf/renderer";
import { buildCertificateDownloadFilename } from "@/lib/pdf/certificate-placeholders";
import { validateCertificateBeforeExport } from "@/lib/pdf/certificate-validation";
import { handleApiError, jsonError } from "@/lib/utils/api-response";
import { buildCertificatePrintData } from "@/services/certificate-print-data";
import type { CertificateRecord } from "@/types/academic";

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
    const { id } = await context.params;
    const db = getAdminFirestore();
    const bulkIdsParam = request.nextUrl.searchParams.get("bulkIds");
    const baseUrl = getServerEnv().APP_BASE_URL.replace(/\/+$/, "");
    let activeTemplate: ReturnType<typeof getActiveCertificateTemplate> | undefined;
    const buildPrintItem = async (cert: CertificateRecord) => {
      const [template, student] = await Promise.all([
        !cert.templateId || ["classic", "modern", "merit"].includes(cert.templateId)
          ? (activeTemplate ??= getActiveCertificateTemplate())
          : getCertificateTemplateById(cert.templateId),
        studentsCollection().doc(cert.studentId).get(),
      ]);
      return {
        template,
        placeholders: await buildCertificatePrintData(db, cert, student.data()),
        verifyUrl: `${baseUrl}/verify/certificate/${encodeURIComponent(cert.verificationId)}`,
      };
    };

    if (bulkIdsParam && actor.role !== "student") {
      const ids = bulkIdsParam
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 50);
      const institute =
        actor.role === "super_admin" ? null : await resolveAuthorizedInstitute(actor);

      const items = [];
      for (const certId of ids) {
        const snap = await db.collection("certificates").doc(certId).get();
        const cert = snap.data() as CertificateRecord | undefined;
        if (!snap.exists || !cert) continue;
        if (institute && cert.instituteId !== institute.id) continue;
        items.push(await buildPrintItem(cert));
      }

      if (items.length === 0) {
        return jsonError(404, "CERTIFICATES_NOT_FOUND", "No valid certificates found.");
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
