import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getInstitutePortalSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { listInstituteStudents } from "@/services/student.service";
import { listInstituteCertificates } from "@/services/certificate.service";
import { getCurrentCertificateTemplate } from "@/services/template-studio.service";
import { getEffectivePlatformPricing } from "@/services/su-platform.service";
import { CertificatesClient } from "@/features/institutes/components/certificates-client";

export const metadata: Metadata = {
  title: "Certificates",
  robots: { index: false, follow: false },
};

export default async function InstituteCertificatesPage({
  searchParams,
}: {
  searchParams: Promise<{ studentId?: string }>;
}) {
  const user = await getInstitutePortalSessionUser();
  if (!user) {
    redirect("/institute/login");
  }
  if (!hasStaffPermission(user, "certificates:read")) {
    redirect("/institute/dashboard");
  }

  const { studentId } = await searchParams;

  const [institute, students, certificates, platformPricing, activeTemplate] =
    await Promise.all([
      resolveAuthorizedInstitute(user),
      hasStaffPermission(user, "students:read")
        ? listInstituteStudents(user)
        : Promise.resolve([]),
      listInstituteCertificates(user),
      getEffectivePlatformPricing().catch(() => null),
      getCurrentCertificateTemplate(),
    ]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-foreground text-xl font-bold tracking-tight">
          Certificate Management
        </h2>
        <p className="text-muted text-sm">
          Generate verifiable completion certificates with unique serial numbers and
          public verification links.
        </p>
      </div>
      <CertificatesClient
        activeTemplate={{ name: activeTemplate.name, version: activeTemplate.version }}
        canExportPress={user.role === "institute_admin" || user.role === "super_admin"}
        students={students}
        initialCertificates={certificates}
        certificateFeePaise={institute.pricing.certificateFeePaise}
        earlyCertificateChargeEnabled={
          platformPricing?.earlyCertificateChargeEnabled ??
          institute.pricing.earlyCertificateChargeEnabled ??
          true
        }
        earlyCertificateChargePaise={
          platformPricing?.earlyCertificateChargePaise ??
          institute.pricing.earlyCertificateChargePaise ??
          100000
        }
        earlyCertificateDisabledPolicy={
          platformPricing?.earlyCertificateDisabledPolicy ??
          institute.pricing.earlyCertificateDisabledPolicy ??
          "free"
        }
        canIssue={hasStaffPermission(user, "certificates:issue")}
        defaultStudentId={studentId}
      />
    </div>
  );
}
