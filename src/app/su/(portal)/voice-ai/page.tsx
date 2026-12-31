import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { getVoiceAiStatusReport } from "@/services/voice-ai.service";
import { VoiceAiStudio } from "@/features/voice-ai/components/voice-ai-studio";

export const metadata: Metadata = {
  title: "AI Voice Automation Studio",
  robots: { index: false, follow: false },
};

export default async function SuVoiceAiPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const initialStatus = await getVoiceAiStatusReport(user);
  return <VoiceAiStudio initialStatus={initialStatus} />;
}
