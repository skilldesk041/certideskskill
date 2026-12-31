import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { hasStaffPermission } from "@/lib/security/permissions";
import { InstituteVoiceAiView } from "@/features/voice-ai/components/institute-voice-ai-view";

export const metadata: Metadata = {
  title: "AI Voice Reminders",
  robots: { index: false, follow: false },
};

export default async function InstituteVoiceAiPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (
    user.role !== "institute_admin" &&
    user.role !== "super_admin" &&
    !hasStaffPermission(user, "fees:read")
  ) {
    redirect("/institute/dashboard");
  }

  return <InstituteVoiceAiView />;
}
