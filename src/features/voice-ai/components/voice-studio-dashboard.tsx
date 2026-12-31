"use client";

import * as React from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  Coins,
  Copy,
  CreditCard,
  Download,
  FlaskConical,
  History,
  LayoutDashboard,
  Mic,
  MicOff,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Radio,
  ShieldCheck,
  Sliders,
  Trash2,
  Volume2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { VoiceAiStatusReport } from "@/services/voice-ai.service";
import { ConversationPlayground } from "./conversation-playground";
import { VoiceAiDevConsole } from "./voice-ai-dev-console";
import { VoiceDesigner } from "./voice-designer";
import { ControlCentrePanel } from "./control-centre-panel";
import { TelephonyGatewayPanel } from "./telephony-gateway-panel";
import { PaymentManagementPanel } from "./payment-management-panel";
import { BillingUsagePanel } from "./billing-usage-panel";

type StudioTab =
  | "overview"
  | "test_call"
  | "agents"
  | "voice_designer"
  | "rules"
  | "knowledge"
  | "scenarios"
  | "history"
  | "telephony"
  | "payments"
  | "control_centre"
  | "billing"
  | "diagnostics"
  | "usage";

interface AgentProfile {
  agent_id: string;
  version: number;
  status: "draft" | "test" | "approved";
  name: string;
  institute_identity: string;
  preferred_language: string;
  greeting_message: string;
  llm_provider: string;
  stt_provider: string;
  tts_provider: string;
  usage_budget_usd: number;
  mandatory_safety_locked: true;
  outbound_calling_enabled: false;
}

interface RuleItem {
  rule_id: string;
  name: string;
  intent_condition: string;
  action: string;
  priority: number;
  requires_verification: boolean;
  enabled: boolean;
}

interface KbItem {
  entry_id: string;
  category: string;
  title: string;
  content: string;
  status: "draft" | "approved";
}

interface ScenarioItem {
  scenario_id: string;
  name: string;
  category: string;
  test_input: string;
  simulation_only: boolean;
  last_status: "not_run" | "passed" | "failed";
  last_duration_ms: number | null;
}

interface HistoryItem {
  session_id: string;
  agent_id: string;
  started_at: string;
  duration_seconds: number;
  language: string;
  final_intent: string;
  outcome: string;
  interruption_count: number;
  estimated_cost_usd: number;
  scenario_status: string | null;
}

interface UsageSummary {
  total_sessions: number;
  total_audio_seconds: number;
  stt_requests: number;
  llm_input_tokens: number;
  llm_output_tokens: number;
  tts_characters: number;
  local_compute_requests: number;
  paid_api_requests: number;
  estimated_total_cost_usd: number;
  daily_budget_usd: number;
  budget_consumed_percent: number;
  invoice_disclaimer: string;
}

interface SimCall {
  simulation_id: string;
  state: string;
  direction: string;
  interruption_count: number;
  events: Array<{ timestamp: string; event: string; detail: string }>;
}

interface TranscriptLine {
  id: string;
  role: "recipient" | "ai" | "system";
  text: string;
  timestamp: string;
  intent?: string | undefined;
  state?: string | undefined;
}

const TABS: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "test_call", label: "Test Call", icon: Phone },
  { id: "agents", label: "Agent Builder", icon: Bot },
  { id: "voice_designer", label: "Voice Designer", icon: Volume2 },
  { id: "rules", label: "Conversation Rules", icon: Sliders },
  { id: "knowledge", label: "Knowledge Base", icon: BookOpen },
  { id: "scenarios", label: "Test Scenarios", icon: FlaskConical },
  { id: "history", label: "Session History", icon: History },
  { id: "telephony", label: "Telephony Gateway", icon: Radio },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "control_centre", label: "Control Centre", icon: BarChart3 },
  { id: "billing", label: "AI Billing", icon: Coins },
  { id: "diagnostics", label: "Diagnostics", icon: Activity },
  { id: "usage", label: "Usage & Cost", icon: Coins },
];

export function VoiceStudioDashboard({ initialStatus }: { initialStatus: VoiceAiStatusReport }) {
  const [tab, setTab] = React.useState<StudioTab>("overview");
  const [agents, setAgents] = React.useState<AgentProfile[]>([]);
  const [rules, setRules] = React.useState<RuleItem[]>([]);
  const [ruleValidation, setRuleValidation] = React.useState<{
    valid: boolean;
    conflicts: string[];
    warnings: string[];
  } | null>(null);
  const [kb, setKb] = React.useState<KbItem[]>([]);
  const [scenarios, setScenarios] = React.useState<ScenarioItem[]>([]);
  const [history, setHistory] = React.useState<HistoryItem[]>([]);
  const [usage, setUsage] = React.useState<UsageSummary | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // Agent builder form
  const [newAgentName, setNewAgentName] = React.useState("");
  const [newAgentLang, setNewAgentLang] = React.useState<"hinglish" | "en" | "hi">("hinglish");

  // KB form
  const [newKbTitle, setNewKbTitle] = React.useState("");
  const [newKbContent, setNewKbContent] = React.useState("");

  // Voice designer preview uses sampleText inside voice_designer tab

  // Simulated call state & real microphone waveform
  const [simCall, setSimCall] = React.useState<SimCall | null>(null);
  const [simDirection, setSimDirection] = React.useState<"outgoing" | "incoming">("outgoing");
  const [simCondition, setSimCondition] = React.useState<
    "good" | "noisy" | "slow_network" | "unstable"
  >("good");
  const [micDevices, setMicDevices] = React.useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = React.useState("");
  const [micMuted, setMicMuted] = React.useState(false);
  const [micLevel, setMicLevel] = React.useState(0);
  const [micError, setMicError] = React.useState<string | null>(null);
  const [speakerVolume, setSpeakerVolume] = React.useState(0.8);
  const [transcript, setTranscript] = React.useState<TranscriptLine[]>([]);
  const [transcriptSearch, setTranscriptSearch] = React.useState("");
  const [simInput, setSimInput] = React.useState("");
  const [simConvId, setSimConvId] = React.useState<string | null>(null);
  const [runningScenarioId, setRunningScenarioId] = React.useState<string | null>(null);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);

  const loadStudioData = React.useCallback(async () => {
    const safeGet = async <T,>(url: string): Promise<T | null> => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        const json = (await res.json()) as { ok?: boolean; data?: T };
        return res.ok && json.ok ? (json.data ?? null) : null;
      } catch {
        return null;
      }
    };
    const [a, r, k, s, h, u] = await Promise.all([
      safeGet<AgentProfile[]>("/api/su/voice-ai/studio/agents"),
      safeGet<RuleItem[]>("/api/su/voice-ai/studio/conversation-rules"),
      safeGet<KbItem[]>("/api/su/voice-ai/studio/knowledge-base"),
      safeGet<ScenarioItem[]>("/api/su/voice-ai/studio/test-scenarios"),
      safeGet<HistoryItem[]>("/api/su/voice-ai/studio/session-history"),
      safeGet<UsageSummary>("/api/su/voice-ai/studio/usage/summary"),
    ]);
    if (a) setAgents(a);
    if (r) setRules(r);
    if (k) setKb(k);
    if (s) setScenarios(s);
    if (h) {
      const seen = new Set<string>();
      const unique = h.filter((item) => {
        if (seen.has(item.session_id)) return false;
        seen.add(item.session_id);
        return true;
      });
      setHistory(unique);
    }
    if (u) setUsage(u);
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadStudioData();
    }, 0);
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices
        .enumerateDevices()
        .then((list) => setMicDevices(list.filter((d) => d.kind === "audioinput")))
        .catch(() => undefined);
    }
    return () => {
      window.clearTimeout(timer);
      stopMic();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopMic() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }

  async function startMic() {
    setMicError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicError("Microphone capture is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true,
      });
      streamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const draw = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = ((data[i] ?? 128) - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        setMicLevel(Math.min(100, Math.round(rms * 250)));

        const canvas = canvasRef.current;
        if (canvas) {
          const c = canvas.getContext("2d");
          if (c) {
            c.clearRect(0, 0, canvas.width, canvas.height);
            c.strokeStyle = "#2563eb";
            c.lineWidth = 2;
            c.beginPath();
            const slice = canvas.width / data.length;
            for (let i = 0; i < data.length; i++) {
              const y = ((data[i] ?? 128) / 255) * canvas.height;
              if (i === 0) c.moveTo(0, y);
              else c.lineTo(i * slice, y);
            }
            c.stroke();
          }
        }
        rafRef.current = requestAnimationFrame(draw);
      };
      draw();
    } catch {
      setMicError("Microphone permission denied or device unavailable.");
    }
  }

  async function handleStartSimCall() {
    setNotice(null);
    const res = await fetch("/api/su/voice-ai/studio/simulations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        direction: simDirection,
        connection_condition: simCondition,
      }),
    });
    const json = (await res.json()) as { ok?: boolean; data?: SimCall };
    if (res.ok && json.ok && json.data) {
      setSimCall(json.data);
      setTranscript([
        {
          id: `sys_${Date.now()}`,
          role: "system",
          text: `Simulated ${simDirection} call started (${json.data.state}). No real telephone call made.`,
          timestamp: new Date().toISOString(),
        },
      ]);
      void startMic();
    }
  }

  async function handleSimAction(
    action: "answer" | "reject" | "hold" | "resume" | "interrupt" | "network_interruption" | "end"
  ) {
    if (!simCall) return;
    const res = await fetch(
      `/api/su/voice-ai/studio/simulations/${encodeURIComponent(simCall.simulation_id)}/action`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      }
    );
    const json = (await res.json()) as { ok?: boolean; data?: SimCall };
    if (res.ok && json.ok && json.data) {
      setSimCall(json.data);
      setTranscript((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: "system",
          text: `Action '${action}' → ${json.data?.state}`,
          timestamp: new Date().toISOString(),
        },
      ]);
      if (action === "end" || action === "reject") {
        stopMic();
        setSimConvId(null);
        void loadStudioData();
      }
    }
  }

  async function handleSendSimMessage() {
    const text = simInput.trim();
    if (!text) return;
    setSimInput("");
    setTranscript((prev) => [
      ...prev,
      { id: `r_${Date.now()}`, role: "recipient", text, timestamp: new Date().toISOString() },
    ]);

    let cid = simConvId;
    if (!cid) {
      const cRes = await fetch("/api/su/voice-ai/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: "Asia/Kolkata" }),
      });
      const cJson = (await cRes.json()) as { ok?: boolean; data?: { session_id?: string } };
      if (!cRes.ok || !cJson.ok || !cJson.data?.session_id) return;
      cid = cJson.data.session_id;
      setSimConvId(cid);
    }

    const mRes = await fetch(
      `/api/su/voice-ai/conversations/${encodeURIComponent(cid)}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      }
    );
    const mJson = (await mRes.json()) as {
      ok?: boolean;
      data?: { reply?: string; state?: string; intent_result?: { primary_intent?: string } };
    };
    if (mRes.ok && mJson.ok && mJson.data?.reply) {
      const reply = mJson.data.reply;
      setTranscript((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "ai",
          text: reply,
          timestamp: new Date().toISOString(),
          intent: mJson.data?.intent_result?.primary_intent,
          state: mJson.data?.state,
        },
      ]);
      // Explicitly browser-only dev speech preview (backend TTS awaits Phase 4)
      if (typeof window !== "undefined" && "speechSynthesis" in window && speakerVolume > 0) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(reply);
        utter.volume = speakerVolume;
        utter.lang = "en-IN";
        window.speechSynthesis.speak(utter);
      }
    }
  }

  async function handleRunScenario(scenarioId: string) {
    setRunningScenarioId(scenarioId);
    try {
      await fetch(
        `/api/su/voice-ai/studio/test-scenarios/${encodeURIComponent(scenarioId)}/run`,
        { method: "POST" }
      );
      await loadStudioData();
    } finally {
      setRunningScenarioId(null);
    }
  }

  async function handleCreateAgent() {
    if (!newAgentName.trim()) return;
    await fetch("/api/su/voice-ai/studio/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newAgentName.trim(), preferred_language: newAgentLang }),
    });
    setNewAgentName("");
    setNotice("Created draft agent profile (safety rules remain locked).");
    await loadStudioData();
  }

  async function handleCreateKb() {
    if (!newKbTitle.trim() || !newKbContent.trim()) return;
    await fetch("/api/su/voice-ai/studio/knowledge-base", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: "faq",
        title: newKbTitle.trim(),
        content: newKbContent.trim(),
        status: "draft",
      }),
    });
    setNewKbTitle("");
    setNewKbContent("");
    await loadStudioData();
  }

  async function handleValidateRules() {
    const res = await fetch("/api/su/voice-ai/studio/conversation-rules/validate", {
      method: "POST",
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { valid: boolean; conflicts: string[]; warnings: string[] };
    };
    if (res.ok && json.ok && json.data) setRuleValidation(json.data);
  }

  function handleExportTranscript() {
    const blob = new Blob([JSON.stringify({ simulated: true, transcript }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `simulated-call-${simCall?.simulation_id || "transcript"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredTranscript = transcriptSearch.trim()
    ? transcript.filter((t) => t.text.toLowerCase().includes(transcriptSearch.toLowerCase()))
    : transcript;

  return (
    <div className="space-y-4">
      {/* Safety Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
          <ShieldCheck className="h-4 w-4" />
          Simulated Voice Studio — No real telephone calls, no production fee mutations, recording
          disabled by default.
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">Phase 5 Studio</Badge>
          <Badge variant="danger">Outbound Calling: Disabled</Badge>
        </div>
      </div>

      {/* Responsive 10-Tab Bar */}
      <div
        role="tablist"
        aria-label="Voice Studio sections"
        className="flex flex-wrap gap-1.5 border-b pb-3"
      >
        {TABS.map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            role="tab"
            aria-selected={tab === id}
            size="sm"
            variant={tab === id ? "primary" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </Button>
        ))}
      </div>

      {notice && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* 1. OVERVIEW */}
      {tab === "overview" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Backend Health</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs">
              <Badge variant={initialStatus.backendReachable ? "success" : "warning"}>
                {initialStatus.backendReachable ? "Reachable" : "Unreachable"}
              </Badge>
              <p className="text-muted">Latency: {initialStatus.latencyMs ?? "—"} ms</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Pipeline Readiness</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs">
              <div>VAD / Audio: Ready (Phase 2)</div>
              <div>LLM / Orchestrator: Ready (Phase 3)</div>
              <div>Backend TTS: Unavailable (Phase 4 pending)</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Agents & Scenarios</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs">
              <div>Agent Profiles: {agents.length}</div>
              <div>Test Scenarios: {scenarios.length}</div>
              <div>Rules: {rules.length}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Estimated Usage</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs">
              <div>Sessions: {usage?.total_sessions ?? 0}</div>
              <div>Est. Cost: ${(usage?.estimated_total_cost_usd ?? 0).toFixed(6)}</div>
              <p className="text-muted text-[10px]">Estimates only — not invoices.</p>
            </CardContent>
          </Card>
          <div className="md:col-span-2 lg:col-span-4">
            <ConversationPlayground />
          </div>
        </div>
      )}

      {/* 2. TEST CALL (SIMULATED) */}
      {tab === "test_call" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="text-sm">Simulated Call Controls</CardTitle>
              <CardDescription className="text-xs">
                Real microphone waveform + simulated call state machine. No real calls placed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Call direction"
                  value={simDirection}
                  onChange={(e) => setSimDirection(e.target.value as "outgoing" | "incoming")}
                  className="border-border bg-background rounded-md border px-2 py-1.5 text-xs"
                >
                  <option value="outgoing">Simulated Outgoing</option>
                  <option value="incoming">Simulated Incoming</option>
                </select>
                <select
                  aria-label="Connection condition"
                  value={simCondition}
                  onChange={(e) =>
                    setSimCondition(
                      e.target.value as "good" | "noisy" | "slow_network" | "unstable"
                    )
                  }
                  className="border-border bg-background rounded-md border px-2 py-1.5 text-xs"
                >
                  <option value="good">Good Connection</option>
                  <option value="noisy">Noisy Background</option>
                  <option value="slow_network">Slow Network</option>
                  <option value="unstable">Unstable Network</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-muted font-medium">Microphone Input Device</label>
                <select
                  aria-label="Microphone device"
                  value={selectedMicId}
                  onChange={(e) => setSelectedMicId(e.target.value)}
                  className="border-border bg-background w-full rounded-md border px-2 py-1.5 text-xs"
                >
                  <option value="">System Default Microphone</option>
                  {micDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Mic ${d.deviceId.slice(0, 6)}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="border-border bg-muted/20 rounded-md border p-2">
                <div className="mb-1 flex items-center justify-between text-[10px]">
                  <span className="text-muted">Live Input Waveform (Real Web Audio)</span>
                  <span>Level: {micLevel}%</span>
                </div>
                <canvas ref={canvasRef} width={360} height={64} className="w-full rounded" />
                {micError && <p className="mt-1 text-red-600">{micError}</p>}
              </div>

              <div className="flex items-center gap-2">
                <label className="text-muted">Speaker Vol</label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.1}
                  value={speakerVolume}
                  onChange={(e) => setSpeakerVolume(Number(e.target.value))}
                  aria-label="Speaker volume"
                  className="flex-1"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const next = !micMuted;
                    setMicMuted(next);
                    streamRef.current?.getAudioTracks().forEach((t) => {
                      t.enabled = !next;
                    });
                  }}
                >
                  {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {micMuted ? "Muted" : "Live"}
                </Button>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" onClick={handleStartSimCall}>
                  <Phone className="h-3.5 w-3.5" />
                  Start Simulated Call
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!simCall}
                  onClick={() => handleSimAction("answer")}
                >
                  <Play className="h-3.5 w-3.5" /> Answer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!simCall}
                  onClick={() => handleSimAction("hold")}
                >
                  <Pause className="h-3.5 w-3.5" /> Hold
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!simCall}
                  onClick={() => handleSimAction("interrupt")}
                >
                  Interrupt
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={!simCall}
                  onClick={() => handleSimAction("end")}
                >
                  <PhoneOff className="h-3.5 w-3.5" /> End
                </Button>
              </div>

              <div className="border-border flex flex-wrap items-center justify-between gap-2 rounded border p-2">
                <Badge variant="default">State: {simCall?.state || "SIMULATED_IDLE"}</Badge>
                <span className="text-muted">Interruptions: {simCall?.interruption_count ?? 0}</span>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-sm">Live Conversation Transcript</CardTitle>
                <CardDescription className="text-xs">
                  Synthetic test session — no private system prompts exposed.
                </CardDescription>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    navigator.clipboard?.writeText(
                      transcript.map((t) => `[${t.role}] ${t.text}`).join("\n")
                    )
                  }
                  disabled={!transcript.length}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleExportTranscript}
                  disabled={!transcript.length}
                >
                  <Download className="h-3.5 w-3.5" /> Export
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Input
                value={transcriptSearch}
                onChange={(e) => setTranscriptSearch(e.target.value)}
                placeholder="Search transcript..."
                className="h-8 text-xs"
              />
              <div className="border-border bg-muted/20 h-[280px] space-y-2 overflow-y-auto rounded-md border p-3">
                {filteredTranscript.length === 0 ? (
                  <p className="text-muted">Start a simulated call and send a message.</p>
                ) : (
                  filteredTranscript.map((line) => (
                    <div key={line.id} className="space-y-0.5">
                      <div className="flex items-center gap-2 text-[10px]">
                        <Badge variant={line.role === "ai" ? "primary" : "outline"}>
                          {line.role}
                        </Badge>
                        {line.intent && <span className="text-muted">intent: {line.intent}</span>}
                        {line.state && <span className="text-muted">state: {line.state}</span>}
                      </div>
                      <p>{line.text}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  value={simInput}
                  onChange={(e) => setSimInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleSendSimMessage();
                    }
                  }}
                  placeholder="Speak or type simulated recipient message..."
                  className="text-xs"
                />
                <Button size="sm" variant="primary" onClick={handleSendSimMessage}>
                  Send
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 3. AGENT BUILDER */}
      {tab === "agents" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Agent Builder (Versioned & Safety-Locked)</CardTitle>
            <CardDescription className="text-xs">
              Mandatory privacy/safety policies and disabled outbound calling cannot be overridden.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <Input
                value={newAgentName}
                onChange={(e) => setNewAgentName(e.target.value)}
                placeholder="New agent name..."
                className="h-8 max-w-xs text-xs"
              />
              <select
                value={newAgentLang}
                onChange={(e) => setNewAgentLang(e.target.value as "hinglish" | "en" | "hi")}
                className="border-border bg-background rounded-md border px-2 py-1 text-xs"
              >
                <option value="hinglish">Hinglish</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
              </select>
              <Button size="sm" variant="primary" onClick={handleCreateAgent}>
                Create Draft Agent
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {agents.map((a) => (
                <div key={a.agent_id} className="border-border rounded-md border p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{a.name}</span>
                    <Badge variant={a.status === "approved" ? "success" : "outline"}>
                      v{a.version} • {a.status}
                    </Badge>
                  </div>
                  <p className="text-muted">
                    Lang: {a.preferred_language} | LLM: {a.llm_provider} | Budget: $
                    {a.usage_budget_usd}
                  </p>
                  <p className="text-muted text-[10px]">
                    Safety Locked: {String(a.mandatory_safety_locked)} | Outbound:{" "}
                    {String(a.outbound_calling_enabled)}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4. VOICE DESIGNER */}
      {tab === "voice_designer" && <VoiceDesigner />}

      {/* 5. CONVERSATION RULES */}
      {tab === "rules" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm">Conversation Rules Builder</CardTitle>
              <CardDescription className="text-xs">
                Typed declarative rules (no arbitrary code execution).
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={handleValidateRules}>
              Validate Conflicts
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {ruleValidation && (
              <div className="border-border rounded border p-2">
                <Badge variant={ruleValidation.valid ? "success" : "danger"}>
                  {ruleValidation.valid ? "No Conflicts" : "Conflicts Found"}
                </Badge>
                {ruleValidation.conflicts.map((c) => (
                  <p key={c} className="mt-1 text-red-600">
                    {c}
                  </p>
                ))}
              </div>
            )}
            <div className="space-y-2">
              {rules.map((r) => (
                <div
                  key={r.rule_id}
                  className="border-border flex flex-wrap items-center justify-between gap-2 rounded border p-2.5"
                >
                  <div>
                    <div className="font-semibold">{r.name}</div>
                    <div className="text-muted">
                      If intent = <code>{r.intent_condition}</code> → <code>{r.action}</code>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {r.requires_verification && <Badge variant="warning">Verify Required</Badge>}
                    <Badge variant="outline">P{r.priority}</Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 6. KNOWLEDGE BASE */}
      {tab === "knowledge" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Institute Knowledge Base (Synthetic)</CardTitle>
            <CardDescription className="text-xs">
              Only approved entries are eligible during conversations; never overrides security
              policies.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              <Input
                value={newKbTitle}
                onChange={(e) => setNewKbTitle(e.target.value)}
                placeholder="Title..."
                className="h-8 text-xs"
              />
              <Input
                value={newKbContent}
                onChange={(e) => setNewKbContent(e.target.value)}
                placeholder="Content..."
                className="h-8 text-xs"
              />
              <Button size="sm" variant="primary" onClick={handleCreateKb}>
                Add Draft Entry
              </Button>
            </div>
            <div className="space-y-2">
              {kb.map((k) => (
                <div key={k.entry_id} className="border-border rounded border p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{k.title}</span>
                    <Badge variant={k.status === "approved" ? "success" : "outline"}>
                      {k.status}
                    </Badge>
                  </div>
                  <p className="text-muted mt-1">{k.content}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 7. TEST SCENARIOS */}
      {tab === "scenarios" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Test Scenario Manager ({scenarios.length})</CardTitle>
            <CardDescription className="text-xs">
              Deterministic real execution against the ConversationOrchestrator & Call Simulator.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {scenarios.map((s) => (
                <div
                  key={s.scenario_id}
                  className="border-border flex items-center justify-between gap-2 rounded border p-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{s.name}</div>
                    <div className="text-muted truncate text-[10px]">
                      {s.category} • {s.test_input}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {s.last_status === "passed" && (
                      <Badge variant="success">
                        <CheckCircle2 className="mr-1 h-3 w-3" /> PASS ({s.last_duration_ms}ms)
                      </Badge>
                    )}
                    {s.last_status === "failed" && (
                      <Badge variant="danger">
                        <XCircle className="mr-1 h-3 w-3" /> FAIL
                      </Badge>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={runningScenarioId === s.scenario_id}
                      onClick={() => handleRunScenario(s.scenario_id)}
                    >
                      Run
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 8. SESSION HISTORY */}
      {tab === "history" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Simulated Session History</CardTitle>
            <CardDescription className="text-xs">
              Tenant-isolated history. Recording is disabled by default.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {history.length === 0 ? (
              <p className="text-muted">No simulated sessions recorded yet.</p>
            ) : (
              history.map((h, idx) => (
                <div
                  key={`${h.session_id}-${idx}`}
                  className="border-border flex flex-wrap items-center justify-between gap-2 rounded border p-2.5"
                >
                  <div>
                    <div className="font-mono font-semibold">{h.session_id}</div>
                    <div className="text-muted text-[10px]">
                      {h.final_intent} • {h.language} • {h.duration_seconds}s • {h.outcome}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">${h.estimated_cost_usd.toFixed(6)}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await fetch(
                          `/api/su/voice-ai/studio/session-history/${encodeURIComponent(h.session_id)}`,
                          { method: "DELETE" }
                        );
                        await loadStudioData();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* TELEPHONY GATEWAY (Phase 7) */}
      {tab === "telephony" && <TelephonyGatewayPanel />}

      {/* SMART PAYMENTS & RECONCILIATION (Phase 9) */}
      {tab === "payments" && <PaymentManagementPanel />}

      {/* CONTROL CENTRE, INCIDENTS & AUDIT (Phase 10) */}
      {tab === "control_centre" && <ControlCentrePanel />}

      {/* MULTI-TENANT AI BILLING & CREDITS (Phase 11) */}
      {tab === "billing" && <BillingUsagePanel />}

      {/* 9. DIAGNOSTICS */}
      {tab === "diagnostics" && <VoiceAiDevConsole initialStatus={initialStatus} />}

      {/* 10. USAGE & COST */}
      {tab === "usage" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Usage & Estimated Cost</CardTitle>
            <CardDescription className="text-xs">
              {usage?.invoice_disclaimer ||
                "Estimated costs are indicative only and do not represent actual provider invoices."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-xs md:grid-cols-4">
            <div className="border-border rounded border p-3">
              <div className="text-muted text-[10px] uppercase">Sessions</div>
              <div className="text-lg font-bold">{usage?.total_sessions ?? 0}</div>
            </div>
            <div className="border-border rounded border p-3">
              <div className="text-muted text-[10px] uppercase">Tokens (In / Out)</div>
              <div className="text-lg font-bold">
                {usage?.llm_input_tokens ?? 0} / {usage?.llm_output_tokens ?? 0}
              </div>
            </div>
            <div className="border-border rounded border p-3">
              <div className="text-muted text-[10px] uppercase">Local vs Paid Requests</div>
              <div className="text-lg font-bold">
                {usage?.local_compute_requests ?? 0} / {usage?.paid_api_requests ?? 0}
              </div>
            </div>
            <div className="border-border rounded border p-3">
              <div className="text-muted text-[10px] uppercase">Est. Cost / Daily Budget</div>
              <div className="text-lg font-bold">
                ${(usage?.estimated_total_cost_usd ?? 0).toFixed(6)} / $
                {usage?.daily_budget_usd ?? 1}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
