import type { Metadata } from "next";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { verifyCertificatePublic } from "@/services/verification.service";
import { PublicVerificationView } from "@/features/verify/components/public-verification-view";

export const metadata: Metadata = buildPrivateNoIndexMetadata(
  "Verify Certificate",
  "Public certificate verification portal for CertiDesk Pro."
);

export default async function PublicVerifyCertificatePage({
  params,
}: {
  params: Promise<{ verificationId: string }>;
}) {
  const { verificationId } = await params;
  const record = await verifyCertificatePublic(verificationId);

  return (
    <PublicVerificationView
      verificationId={verificationId}
      expectedType="certificate"
      record={record}
    />
  );
}
