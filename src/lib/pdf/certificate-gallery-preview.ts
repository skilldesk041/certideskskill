import "server-only";
import QRCode from "qrcode";
import { buildCertificateDocumentHtml } from "./certificate-html";
import { CERTIFICATE_SAMPLE_PROFILES } from "./certificate-placeholders";
import { ROYAL_DEMO_VALUES } from "./royal-academic";
import type { CertificateTemplateRecord } from "@/types/templates";

const previews = new Map<string, string>();
const demoUrl = "https://example.test/verify/certificate/DEMO";
let qr: Promise<string> | undefined;

export async function buildGalleryPreview(template: CertificateTemplateRecord) {
  const key = `${template.id}:${template.version}`;
  const cached = previews.get(key);
  if (cached) {
    previews.delete(key);
    previews.set(key, cached);
    return cached;
  }
  const qrDataUrl = await (qr ??= QRCode.toString(demoUrl, {
    type: "svg",
    margin: 4,
  }).then((svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`));
  const placeholders = {
    ...CERTIFICATE_SAMPLE_PROFILES[0]!.values,
    ...ROYAL_DEMO_VALUES,
    course_name: ROYAL_DEMO_VALUES.course_code ?? "",
    registration_number: "DEMO REGISTRATION",
    verification_url: demoUrl,
  };
  const html = buildCertificateDocumentHtml({
    template,
    placeholders,
    qrDataUrl,
  });
  if (previews.size >= 32) previews.delete(previews.keys().next().value!);
  previews.set(key, html);
  return html;
}
