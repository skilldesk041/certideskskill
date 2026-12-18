import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { getSessionUser } from "@/lib/security/session";
import {
  getActiveMarksheetTemplate,
  listMarksheetTemplates,
} from "@/services/template-studio.service";
import { buildMarksheetDocument, DEMO_MARKSHEET } from "@/lib/pdf/marksheet-document";
import {
  CertificateTemplateGallery,
  type TemplateGalleryCard,
} from "@/features/super-admin/components/certificate-template-gallery";
import type { MarksheetTemplateRecord } from "@/types/templates";

const cache = new Map<string, TemplateGalleryCard>();
const demoQr = QRCode.toString("https://example.test/verify/marksheet/DEMO", {
  type: "svg",
}).then((svg) => "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"));

async function card(template: MarksheetTemplateRecord) {
  const key = template.id + ":" + template.version;
  const cached = cache.get(key);
  if (cached) return cached;
  const landscape = template.orientation === "landscape";
  const result = {
    id: template.id,
    name: template.name,
    version: template.version,
    status: template.status,
    widthMm: landscape ? 297 : 210,
    heightMm: landscape ? 210 : 297,
    preview: buildMarksheetDocument(template, DEMO_MARKSHEET, await demoQr),
  };
  if (cache.size >= 30) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

export default async function SuMarksheetTemplatesPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su/login");
  const [templates, active] = await Promise.all([
    listMarksheetTemplates(),
    getActiveMarksheetTemplate(),
  ]);
  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-foreground text-xl font-bold">Marksheet Template Studio</h2>
        <p className="text-muted text-sm">
          Design and publish academic marksheets for all institutes.
        </p>
      </header>
      <CertificateTemplateGallery
        documentType="marksheet"
        templates={await Promise.all(templates.map(card))}
        active={{ templateId: active.id, version: active.version }}
        activeVersion={await card(active)}
      />
    </div>
  );
}
