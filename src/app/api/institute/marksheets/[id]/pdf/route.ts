import { NextRequest } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getServerEnv } from "@/config/env.server";
import { institutesCollection } from "@/lib/firebase/firestore";
import { requireSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import {
  getActiveMarksheetTemplate,
  getSavedMarksheetTemplate,
} from "@/services/template-studio.service";
import { recordAuditLog } from "@/services/audit.service";
import { renderMarksheetPdfBuffer } from "@/lib/pdf/renderer";
import { renderMarksheetBatch, renderMarksheetHtml } from "@/lib/pdf/marksheet-pdf";
import {
  convertPrintPdf,
  getCertificatePressCapabilities,
} from "@/lib/pdf/certificate-press";
import {
  certificatePressSchema,
  PSD_MAX_PAGES,
} from "@/lib/pdf/certificate-press-options";
import { convertPrintPdfToPsd } from "@/lib/pdf/print-psd";
import { handleApiError, jsonError } from "@/lib/utils/api-response";
import type { StudentMarksheetRecord } from "@/types/academic";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireSessionUser();
    const { id } = await context.params;
    if (actor.role !== "student" && !hasStaffPermission(actor, "exams:read")) {
      return jsonError(403, "FORBIDDEN", "Missing exams:read permission.");
    }
    const query = request.nextUrl.searchParams;
    const format = query.get("format") ?? "pdf";
    const press = query.get("press");
    if (!["pdf", "corel", "html", "svg", "eps", "psd"].includes(format))
      return jsonError(400, "INVALID_FORMAT", "Choose a supported marksheet format.");
    const bulk = query.get("bulkIds");
    if (
      (bulk || press || ["corel", "svg", "eps", "psd"].includes(format)) &&
      actor.role !== "institute_admin" &&
      actor.role !== "super_admin"
    ) {
      return jsonError(
        403,
        "FORBIDDEN",
        "Bulk and professional exports require an Institute Admin."
      );
    }
    if (press === "capabilities")
      return Response.json({ ...getCertificatePressCapabilities(), cmyk: false });
    const professional = Boolean(
      press || ["corel", "svg", "eps", "psd"].includes(format)
    );
    const options = professional
      ? certificatePressSchema.safeParse(Object.fromEntries(query))
      : undefined;
    if (options && (!options.success || options.data.colorProfile !== "source-rgb"))
      return jsonError(
        400,
        "INVALID_PRINT_OPTIONS",
        "Choose valid print settings and the RGB profile."
      );
    const ids = bulk ? [...new Set(bulk.split(","))] : [id];
    const batchLimit = format === "psd" ? PSD_MAX_PAGES : 30;
    if (
      ids.length > batchLimit ||
      ids.some((value) => !/^[\w-]{1,180}$/.test(value)) ||
      (bulk && format === "html")
    ) {
      return jsonError(
        400,
        "INVALID_BATCH",
        `Choose up to ${batchLimit} valid marksheets for export.`
      );
    }
    const db = getAdminFirestore();
    const institute =
      actor.role === "student" || actor.role === "super_admin"
        ? null
        : await resolveAuthorizedInstitute(actor);
    const refs = ids.map((value) => db.collection("marksheets").doc(value));
    const snapshots = bulk ? await db.getAll(...refs) : [await refs[0]!.get()];
    const records = snapshots.map(
      (snap) => snap.data() as StudentMarksheetRecord | undefined
    );
    for (const record of records) {
      if (!record) return jsonError(404, "MARKSHEET_NOT_FOUND", "Marksheet not found.");
      if (
        (institute && record.instituteId !== institute.id) ||
        (actor.role === "student" &&
          (record.studentId !== actor.studentId ||
            record.instituteId !== actor.instituteId ||
            !record.published))
      ) {
        return jsonError(403, "FORBIDDEN", "Access denied.");
      }
    }
    const templates = new Map<string, ReturnType<typeof getActiveMarksheetTemplate>>();
    const institutes = new Map<string, Promise<string>>();
    const base = getServerEnv().APP_BASE_URL.replace(/\/+$/, "");
    const items = await Promise.all(
      records.map(async (entry) => {
        const record = entry!;
        const version = record.templateVersion;
        const key = version ? version.templateId + ":" + version.version : "legacy";
        if (!templates.has(key))
          templates.set(
            key,
            version
              ? getSavedMarksheetTemplate(version)
              : getActiveMarksheetTemplate(true)
          );
        if (!institutes.has(record.instituteId))
          institutes.set(
            record.instituteId,
            record.printDetails?.institute_name
              ? Promise.resolve(record.printDetails.institute_name)
              : institutesCollection()
                  .doc(record.instituteId)
                  .get()
                  .then((snap) => snap.data()?.name || "CertiDesk Institute")
          );
        return {
          record,
          template: await templates.get(key)!,
          instituteName: await institutes.get(record.instituteId)!,
          verifyUrl:
            base +
            "/verify/marksheet/" +
            encodeURIComponent(record.verificationId || record.id),
        };
      })
    );
    if (format === "html")
      return new Response(await renderMarksheetHtml(items[0]!), {
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data:; sandbox",
        },
      });
    const first = items[0]!;
    const bytes =
      !professional && !bulk && !first.record.templateVersion && format === "pdf"
        ? await renderMarksheetPdfBuffer({ ...first, marksheet: first.record })
        : await renderMarksheetBatch(items, options?.data);
    const converted =
      format === "svg" || format === "eps"
        ? await convertPrintPdf(bytes, format, bulk ? "Marksheets" : id)
        : format === "psd"
          ? await convertPrintPdfToPsd(bytes, bulk ? "Marksheets" : id, Boolean(bulk))
          : undefined;
    if (bulk || professional)
      await recordAuditLog({
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: institute?.id ?? first.record.instituteId,
        targetId: bulk ? null : first.record.id,
        metadata: { marksheetExport: format, count: items.length },
      });
    if (converted)
      return new Response(Buffer.from(converted.bytes), {
        headers: {
          "Content-Type": converted.mime,
          "Content-Disposition": `attachment; filename="${converted.name}"`,
          "Cache-Control": "no-store",
        },
      });
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          (bulk || professional || query.get("download") === "1"
            ? "attachment"
            : "inline") +
          '; filename="' +
          (bulk ? "Marksheets.pdf" : id + ".pdf") +
          '"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
