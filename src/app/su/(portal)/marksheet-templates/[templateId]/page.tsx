import { redirect } from "next/navigation";

export default async function MarksheetTemplateIndexPage({
  params,
}: {
  params: Promise<{ templateId: string }>;
}) {
  const { templateId } = await params;
  redirect(`/su/marksheet-templates/${templateId}/editor`);
}
