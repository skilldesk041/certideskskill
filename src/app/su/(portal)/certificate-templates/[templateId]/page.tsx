import { redirect } from "next/navigation";

export default async function CertificateTemplateIndexPage({
  params,
}: {
  params: Promise<{ templateId: string }>;
}) {
  const { templateId } = await params;
  redirect(`/su/certificate-templates/${templateId}/editor`);
}
