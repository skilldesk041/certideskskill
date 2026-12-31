"use client";

import { VoiceStudioDashboard } from "./voice-studio-dashboard";
import type { VoiceAiStatusReport } from "@/services/voice-ai.service";

export function VoiceAiStudio({ initialStatus }: { initialStatus: VoiceAiStatusReport }) {
  return <VoiceStudioDashboard initialStatus={initialStatus} />;
}
