"use client";

import * as React from "react";
import {
  Download,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

interface LlmProviderSummary {
  provider: string;
  configured_default: boolean;
  available: boolean;
  model: string | null;
  is_local: boolean;
  is_paid: boolean;
  endpoint_host: string | null;
}

interface MessageDiagnostics {
  utterance_id: string;
  state: string;
  previous_state: string;
  language: string;
  intent_result: {
    primary_intent: string;
    intents: Array<{ intent: string; matched_rule: string | null; score_source: string }>;
    requires_clarification: boolean;
    requires_escalation: boolean;
  };
  entities: {
    monetary_amount_inr: number | null;
    calendar_date_iso: string | null;
    relative_date_label: string | null;
    preferred_callback_time: string | null;
    payment_method: string | null;
    needs_confirmation: boolean;
    timezone: string;
  };
  injection_assessment: {
    blocked: boolean;
    risk_level: string;
    categories: string[];
  };
  tool_calls: Array<{
    call_id: string;
    tool_name: string;
    status: string;
    execution_mode: string;
    output_summary: Record<string, unknown>;
    error_code: string | null;
  }>;
  validation: {
    passed: boolean;
    fallback_used: boolean;
    violations: string[];
  };
  deterministic: boolean;
  provider: string;
  model: string;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    source: string;
    estimated_cost_usd: number | null;
    cost_is_estimate: boolean;
  };
  latency_ms: number;
  ttft_ms: number | null;
  execution_mode: string;
}

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  diagnostics?: MessageDiagnostics;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function ConversationPlayground() {
  const [providers, setProviders] = React.useState<LlmProviderSummary[]>([]);
  const [selectedProvider, setSelectedProvider] = React.useState("deterministic");
  const [modelName, setModelName] = React.useState("");
  const [language, setLanguage] = React.useState<"en" | "hi" | "hinglish">("hinglish");
  const [agentName, setAgentName] = React.useState("Aria");
  const [greeting, setGreeting] = React.useState("");
  const [maxLength, setMaxLength] = React.useState(320);
  const [policyVersion] = React.useState("1.0.0");

  const [conversationId, setConversationId] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<ChatEntry[]>([]);
  const [inputText, setInputText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [listening, setListening] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [latestDiag, setLatestDiag] = React.useState<MessageDiagnostics | null>(null);
  const [sessionState, setSessionState] = React.useState<string>("NOT_STARTED");

  const abortRef = React.useRef<AbortController | null>(null);
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);

  React.useEffect(() => {
    let mounted = true;
    fetch("/api/su/voice-ai/llm/providers", { cache: "no-store" })
      .then((r) => r.json())
      .then((json: { ok?: boolean; data?: { providers?: LlmProviderSummary[] } }) => {
        if (!mounted || !json.ok || !json.data?.providers) return;
        setProviders(json.data.providers);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      abortRef.current?.abort();
      recognitionRef.current?.stop();
    };
  }, []);

  async function ensureSession(): Promise<string | null> {
    if (conversationId) return conversationId;
    const res = await fetch("/api/su/voice-ai/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: selectedProvider === "deterministic" ? null : selectedProvider,
        model: modelName.trim() || null,
        timezone: "Asia/Kolkata",
        policy: {
          policy_version: policyVersion,
          institute_name: "CertiDesk Demo Institute",
          assistant_name: agentName.trim() || "Aria",
          preferred_language: language,
          greeting: greeting.trim() || null,
          max_response_length: Math.max(80, Math.min(1000, maxLength)),
        },
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { session_id?: string; state?: string };
      error?: { message?: string };
    };
    if (!res.ok || !json.ok || !json.data?.session_id) {
      setError(json.error?.message || "Failed to start conversation session.");
      return null;
    }
    setConversationId(json.data.session_id);
    setSessionState(json.data.state || "INITIALIZED");
    return json.data.session_id;
  }

  async function handleStartNewSession() {
    abortRef.current?.abort();
    setConversationId(null);
    setMessages([]);
    setLatestDiag(null);
    setSessionState("NOT_STARTED");
    setError(null);
    setBusy(true);
    try {
      const id = await ensureSession();
      if (id) {
        setSessionState("INITIALIZED");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSend() {
    const trimmed = inputText.trim();
    if (!trimmed || busy) return;
    setError(null);
    setBusy(true);
    setInputText("");

    const userEntry: ChatEntry = {
      id: `u_${Date.now()}`,
      role: "user",
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userEntry]);

    try {
      const sid = await ensureSession();
      if (!sid) return;

      const controller = new AbortController();
      abortRef.current = controller;

      const res = await fetch(
        `/api/su/voice-ai/conversations/${encodeURIComponent(sid)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            text: trimmed,
            utterance_id: `utt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            language_hint: language,
            provider: selectedProvider === "deterministic" ? null : selectedProvider,
            model: modelName.trim() || null,
          }),
        }
      );

      const json = (await res.json()) as {
        ok?: boolean;
        data?: MessageDiagnostics & { reply?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message || "Failed to generate conversation reply.");
        return;
      }

      const diag = json.data;
      setLatestDiag(diag);
      setSessionState(diag.state);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: String(diag.reply ?? ""),
          timestamp: new Date().toISOString(),
          diagnostics: diag,
        },
      ]);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setError("Response cancelled.");
      } else {
        setError("Network error while communicating with Voice AI backend.");
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  async function handleCancel() {
    abortRef.current?.abort();
    if (!conversationId) return;
    await fetch(`/api/su/voice-ai/conversations/${encodeURIComponent(conversationId)}/cancel`, {
      method: "POST",
    }).catch(() => undefined);
    setSessionState("CANCELLED");
  }

  function handleClear() {
    abortRef.current?.abort();
    setConversationId(null);
    setMessages([]);
    setLatestDiag(null);
    setSessionState("NOT_STARTED");
    setError(null);
  }

  function handleExportTranscript() {
    const payload = {
      exported_at: new Date().toISOString(),
      execution_mode: "simulated_synthetic_fixtures_only",
      conversation_id: conversationId,
      policy_version: policyVersion,
      language,
      messages: messages.map((m) => ({
        role: m.role,
        text: m.text,
        timestamp: m.timestamp,
        intent: m.diagnostics?.intent_result.primary_intent ?? null,
        state: m.diagnostics?.state ?? null,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `certidesk-voice-test-${conversationId || "session"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleToggleMic() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError("Browser SpeechRecognition is not supported in this browser.");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = language === "hi" ? "hi-IN" : "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
          <ShieldCheck className="h-4 w-4" />
          Synthetic Test Fixtures Only — Production student & fee mutations are disabled.
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">Policy v{policyVersion}</Badge>
          <Badge variant="default">State: {sessionState}</Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Configuration Panel */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Agent Configuration</CardTitle>
            <CardDescription className="text-xs">
              No hidden system prompts or secrets exposed.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="text-muted font-medium">LLM Provider</label>
              <select
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value)}
                className="border-border bg-background text-foreground w-full rounded-md border px-2.5 py-1.5 text-xs"
              >
                <option value="deterministic">Deterministic (0 cost)</option>
                {providers.map((p) => (
                  <option key={p.provider} value={p.provider}>
                    {p.provider} {p.available ? "(configured)" : "(unavailable)"}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-muted font-medium">Model Override</label>
              <Input
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="Default configured model"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-muted font-medium">Language Preference</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as "en" | "hi" | "hinglish")}
                className="border-border bg-background text-foreground w-full rounded-md border px-2.5 py-1.5 text-xs"
              >
                <option value="hinglish">Hinglish (Auto-adapt)</option>
                <option value="en">English</option>
                <option value="hi">Hindi (Devanagari)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-muted font-medium">Agent Name</label>
              <Input
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-muted font-medium">Custom Greeting</label>
              <Input
                value={greeting}
                onChange={(e) => setGreeting(e.target.value)}
                placeholder="Optional greeting override"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-muted font-medium">Max Response Length (chars)</label>
              <Input
                type="number"
                min={80}
                max={1000}
                value={maxLength}
                onChange={(e) => setMaxLength(Number(e.target.value) || 320)}
                className="h-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={handleStartNewSession} disabled={busy}>
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                New Session
              </Button>
              <Button size="sm" variant="outline" onClick={handleClear}>
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Clear
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Conversation Interface */}
        <Card className="flex flex-col lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="flex items-center gap-1.5 text-sm font-semibold">
                <Sparkles className="h-4 w-4 text-primary" />
                Conversation Playground
              </CardTitle>
              <CardDescription className="text-xs">
                {conversationId ? `Session: ${conversationId}` : "Send a message to begin."}
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={handleExportTranscript}
              disabled={messages.length === 0}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Export
            </Button>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-3">
            <div className="border-border bg-muted/20 h-[360px] space-y-2.5 overflow-y-auto rounded-md border p-3">
              {messages.length === 0 ? (
                <div className="text-muted flex h-full items-center justify-center text-center text-xs">
                  Try: &ldquo;Hello&rdquo;, &ldquo;Yes speaking&rdquo;, &ldquo;Fee kitni baki
                  hai?&rdquo;, &ldquo;I will pay ₹5000 tomorrow via UPI&rdquo;, or &ldquo;Stop
                  calling me&rdquo;.
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                        m.role === "user"
                          ? "bg-primary text-primary-foreground"
                          : "border-border bg-background border"
                      }`}
                    >
                      <p>{m.text}</p>
                      {m.diagnostics && (
                        <div className="text-muted mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span>{m.diagnostics.intent_result.primary_intent}</span>
                          <span>•</span>
                          <span>{m.diagnostics.latency_ms}ms</span>
                          <span>•</span>
                          <span>{m.diagnostics.provider}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {error && (
              <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                {error}
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="icon"
                variant={listening ? "destructive" : "outline"}
                onClick={handleToggleMic}
                title="Browser microphone transcription input"
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </Button>
              <Input
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Type message in English, Hindi, or Hinglish..."
                disabled={busy}
                className="text-xs"
              />
              {busy ? (
                <Button type="button" size="sm" variant="destructive" onClick={handleCancel}>
                  <Square className="mr-1 h-3.5 w-3.5" />
                  Stop
                </Button>
              ) : (
                <Button type="button" size="sm" onClick={handleSend} disabled={!inputText.trim()}>
                  <Send className="mr-1 h-3.5 w-3.5" />
                  Send
                </Button>
              )}
            </div>
            {busy && (
              <div className="text-muted flex items-center gap-2 text-xs">
                <Spinner className="h-3.5 w-3.5" />
                Processing utterance...
              </div>
            )}
          </CardContent>
        </Card>

        {/* Developer Diagnostics */}
        <Card className="lg:col-span-4">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Developer Diagnostics</CardTitle>
            <CardDescription className="text-xs">
              Live intent, entities, state, tools, validation, and cost estimates.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {!latestDiag ? (
              <p className="text-muted">No turns processed yet.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="border-border rounded border p-2">
                    <div className="text-muted text-[10px] uppercase">Primary Intent</div>
                    <div className="font-mono font-semibold">
                      {latestDiag.intent_result.primary_intent}
                    </div>
                  </div>
                  <div className="border-border rounded border p-2">
                    <div className="text-muted text-[10px] uppercase">State / Language</div>
                    <div className="font-mono font-semibold">
                      {latestDiag.state} ({latestDiag.language})
                    </div>
                  </div>
                  <div className="border-border rounded border p-2">
                    <div className="text-muted text-[10px] uppercase">Latency / TTFT</div>
                    <div className="font-mono font-semibold">
                      {latestDiag.latency_ms}ms / {latestDiag.ttft_ms ?? "—"}ms
                    </div>
                  </div>
                  <div className="border-border rounded border p-2">
                    <div className="text-muted text-[10px] uppercase">Tokens (Est. Cost)</div>
                    <div className="font-mono font-semibold">
                      {latestDiag.usage.prompt_tokens}/{latestDiag.usage.completion_tokens} ($
                      {(latestDiag.usage.estimated_cost_usd ?? 0).toFixed(6)})
                    </div>
                  </div>
                </div>

                <div className="border-border rounded border p-2">
                  <div className="text-muted mb-1 text-[10px] uppercase">Extracted Entities</div>
                  <pre className="max-h-28 overflow-auto font-mono text-[10px]">
                    {JSON.stringify(latestDiag.entities, null, 2)}
                  </pre>
                </div>

                <div className="border-border rounded border p-2">
                  <div className="text-muted mb-1 text-[10px] uppercase">
                    Tool Executions ({latestDiag.tool_calls.length})
                  </div>
                  {latestDiag.tool_calls.length === 0 ? (
                    <span className="text-muted">None</span>
                  ) : (
                    <ul className="space-y-1">
                      {latestDiag.tool_calls.map((t) => (
                        <li key={t.call_id} className="flex items-center justify-between font-mono">
                          <span>
                            {t.tool_name} ({t.execution_mode})
                          </span>
                          <Badge variant={t.status === "completed" ? "success" : "danger"}>
                            {t.status}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={latestDiag.validation.passed ? "success" : "danger"}>
                    Validation: {latestDiag.validation.passed ? "PASSED" : "FALLBACK"}
                  </Badge>
                  <Badge
                    variant={latestDiag.injection_assessment.blocked ? "danger" : "outline"}
                  >
                    Injection Guard:{" "}
                    {latestDiag.injection_assessment.blocked ? "BLOCKED" : "CLEAR"}
                  </Badge>
                  <Badge variant="outline">Usage: {latestDiag.usage.source}</Badge>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
