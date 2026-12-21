import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { getCertificateTemplateGallery } from "@/services/template-studio.service";
import { getCertificateEligibilitySettings } from "@/services/certificate-eligibility.service";
import { CertificateEligibilityToggle } from "@/features/super-admin/components/certificate-eligibility-toggle";
import { buttonVariants } from "@/components/ui/button";

import {
  CertificateTemplateGallery,
  type TemplateGalleryCard,
} from "@/features/super-admin/components/certificate-template-gallery";
import { buildGalleryPreview } from "@/lib/pdf/certificate-gallery-preview";
import type { CertificateTemplateRecord } from "@/types/templates";

export default async function SuCertificateTemplatesPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su/login");

  const [gallery, eligibilitySettings] = await Promise.all([
    getCertificateTemplateGallery(),
    getCertificateEligibilitySettings(),
  ]);

  const toCard = async (
    template: CertificateTemplateRecord
  ): Promise<TemplateGalleryCard> => {
    const { id, name, version, status, widthMm, heightMm } = template;
    return {
      id,
      name,
      version,
      status,
      widthMm,
      heightMm,
      preview: await buildGalleryPreview(template),
    };
  };
  const [templates, activeVersion] = await Promise.all([
    Promise.all(gallery.templates.map(toCard)),
    gallery.activeVersion && toCard(gallery.activeVersion),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-foreground text-xl font-bold">
            Certificate Template Studio
          </h2>
          <p className="text-muted text-xs">
            Design and publish A4 vector certificate templates for all institutes.
          </p>
        </div>
        <Link
          prefetch={false}
          href="/su/certificate-templates/new"
          className={buttonVariants({ variant: "primary", size: "sm" })}
        >
          + New Template
        </Link>
      </div>

      <CertificateEligibilityToggle initialSettings={eligibilitySettings} />

      <CertificateTemplateGallery
        templates={templates}
        active={gallery.active}
        activeVersion={activeVersion}
      />
    </div>
  );
}
