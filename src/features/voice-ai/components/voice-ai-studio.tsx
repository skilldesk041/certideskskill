"use client";

import * as React from "react";
import { Activity, MessageSquareText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConversationPlayground } from "./conversation-playground";
import { VoiceAiDevConsole } from "./voice-ai-dev-console";
import type { VoiceAiStatusReport } from "@/services/voice-ai.service";

export function VoiceAiStudio({ initialStatus }: { initialStatus: VoiceAiStatusReport }) {
  const [tab, setTab] = React.useState<"playground" | "diagnostics">("playground");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={tab === "playground" ? "primary" : "outline"}
            onClick={() => setTab("playground")}
          >
            <MessageSquareText className="mr-1.5 h-4 w-4" />
            Conversation Playground
          </Button>
          <Button
            size="sm"
            variant={tab === "diagnostics" ? "primary" : "outline"}
            onClick={() => setTab("diagnostics")}
          >
            <Activity className="mr-1.5 h-4 w-4" />
            Diagnostics Console
          </Button>
        </div>
        <Badge variant="outline">Phase 3 — Conversation Intelligence</Badge>
      </div>

      {tab === "playground" ? (
        <ConversationPlayground />
      ) : (
        <VoiceAiDevConsole initialStatus={initialStatus} />
      )}
    </div>
  );
}
