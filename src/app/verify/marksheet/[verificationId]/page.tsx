import type { Metadata } from "next";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { verifyMarksheetPublic } from "@/services/verification.service";
import { PublicVerificationView } from "@/features/verify/components/public-verification-view";

export const metadata: Metadata = buildPrivateNoIndexMetadata(
  "Verify Marksheet",
  "Public marksheet verification portal for CertiDesk Pro."
);

export default async function PublicVerifyMarksheetPage({
  params,
}: {
  params: Promise<{ verificationId: string }>;
}) {
  const { verificationId } = await params;
  const record = await verifyMarksheetPublic(verificationId);

  return (
    <PublicVerificationView
      verificationId={verificationId}
      expectedType="marksheet"
      record={record}
    />
  );
}
