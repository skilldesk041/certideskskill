import type { Metadata } from "next";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { resolvePublicVerificationById } from "@/services/verification.service";
import { PublicVerificationView } from "@/features/verify/components/public-verification-view";

export const metadata: Metadata = buildPrivateNoIndexMetadata(
  "Verify Document",
  "Public certificate and marksheet verification portal for CertiDesk Pro."
);

export default async function PublicVerifyDocumentPage({
  params,
}: {
  params: Promise<{ verificationId: string }>;
}) {
  const { verificationId } = await params;
  const record = await resolvePublicVerificationById(verificationId);

  return (
    <PublicVerificationView
      verificationId={verificationId}
      expectedType="any"
      record={record}
    />
  );
}
