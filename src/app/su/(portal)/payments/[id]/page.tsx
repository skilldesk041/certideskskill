import { redirect } from "next/navigation";

export default async function SuPaymentDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/su/payments?search=${encodeURIComponent(id)}`);
}
