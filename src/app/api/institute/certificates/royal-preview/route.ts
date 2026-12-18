import QRCode from "qrcode";
import { getServerEnv } from "@/config/env.server";
import { buildCertificateDocumentHtml } from "@/lib/pdf/certificate-html";
import {
  resolveApprovedPlaceholders,
  type CertificatePlaceholderValues,
} from "@/lib/pdf/certificate-placeholders";
import {
  applyRoyalBranding,
  ROYAL_ACADEMIC_ID,
  ROYAL_DEMO_VALUES,
} from "@/lib/pdf/royal-academic";
import { hasStaffPermission } from "@/lib/security/permissions";
import { requireSessionUser } from "@/lib/security/session";
import { handleApiError, jsonError } from "@/lib/utils/api-response";
import { getInstituteSettings } from "@/services/institute-ops.service";
import { getCertificateTemplateById } from "@/services/template-studio.service";

export async function GET() {
  try {
    const actor = await requireSessionUser("institute");
    if (!hasStaffPermission(actor, "certificates:read"))
      return jsonError(403, "FORBIDDEN", "Missing certificates:read permission.");
    const [{ institute, settings }, preset] = await Promise.all([
      getInstituteSettings(actor),
      getCertificateTemplateById(ROYAL_ACADEMIC_ID),
    ]);
    const branding = settings.certificateBranding ?? {};
    const verifyUrl = `${getServerEnv().APP_BASE_URL.replace(/\/+$/, "")}/verify/certificate/DEMO`;
    const template = applyRoyalBranding(preset, branding);
    const placeholders: CertificatePlaceholderValues = {
      ...ROYAL_DEMO_VALUES,
      institute_name: institute.name,
      institute_logo: branding.logo ?? "",
      institute_subtitle: branding.subtitle ?? "",
      institute_contact: [institute.address, branding.website, institute.phone]
        .filter(Boolean)
        .join(" · "),
      certificate_title: branding.title || "CERTIFICATE OF COMPLETION",
      course_period_statement: `Conducted by ${institute.name} from 01 Jan 2026 to 31 Dec 2026.`,
      footer_tagline: branding.footerTagline ?? "",
      institute_registration_number: branding.registrationNumber ?? "",
      udyam_number: branding.udyamNumber ?? "",
      iso_certification: branding.isoVerified ? (branding.isoDetails ?? "") : "",
      director_name: branding.directorName ?? "",
      director_designation: branding.directorTitle ?? "",
      director_signature: branding.directorSignature ?? "",
      signatory_name: settings.certificateSignatoryName,
      signatory_designation: settings.certificateSignatoryTitle,
      authorized_signatory: branding.authorizedSignature ?? "",
      verification_url: verifyUrl,
    };
    if (branding.statement)
      placeholders.certificate_statement = resolveApprovedPlaceholders(
        branding.statement,
        placeholders
      );
    const html = buildCertificateDocumentHtml({
      template: { ...template, watermarkText: "DEMONSTRATION", watermarkOpacity: 0.12 },
      placeholders,
      qrDataUrl: await QRCode.toDataURL(verifyUrl, { width: 480, margin: 4 }),
    });
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
