"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import {
  Ban,
  CheckCircle2,
  ClipboardCheck,
  LayoutDashboard,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Users,
  Volume2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ActionReviewQueue } from "./action-review-queue";

type AdminVoiceTab = "dashboard" | "list" | "call" | "queue" | "settings";

interface EligibilityItem {
  student: {
    studentId: string;
    studentCode: string;
    displayName: string;
    courseName: string;
    status: string;
    hasAuthorizedAdultContact?: boolean;
  };
  eligibility: {
    eligible: boolean;
    category: string;
    reasons: string[];
  };
  overduePaise: number;
}

interface CallChatLine {
  id: string;
  role: "admin" | "ai";
  text: string;
  intent?: string | undefined;
}

export function InstituteVoiceAiView() {
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab") as AdminVoiceTab | null;

  const resolvedUrlTab: AdminVoiceTab =
    urlTab && ["dashboard", "list", "call", "queue", "settings"].includes(urlTab)
      ? urlTab
      : "dashboard";
  const [overrideTab, setOverrideTab] = React.useState<{
    sourceUrlTab: AdminVoiceTab;
    tab: AdminVoiceTab;
  } | null>(null);
  const tab: AdminVoiceTab =
    overrideTab && overrideTab.sourceUrlTab === resolvedUrlTab
      ? overrideTab.tab
      : resolvedUrlTab;
  const setTab = React.useCallback(
    (next: AdminVoiceTab) => {
      setOverrideTab({ sourceUrlTab: resolvedUrlTab, tab: next });
    },
    [resolvedUrlTab]
  );

  const [items, setItems] = React.useState<EligibilityItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);

  // Filters for Call List & Exclusions
  const [searchQuery, setSearchQuery] = React.useState("");
  const [filterCat, setFilterCat] = React.useState<string>("all");

  // Instant Simulated AI Call state
  const [selectedStudent, setSelectedStudent] = React.useState<EligibilityItem | null>(null);
  const [callInput, setCallInput] = React.useState("");
  const [callConvId, setCallConvId] = React.useState<string | null>(null);
  const [callLang, setCallLang] = React.useState<"hinglish" | "hi" | "en">("hinglish");
  const [callBusy, setCallBusy] = React.useState(false);
  const [callLog, setCallLog] = React.useState<CallChatLine[]>([]);
  const [speakReplies, setSpeakReplies] = React.useState(true);

  const loadEligibility = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/su/voice-ai/integration/defaulters?limit=50", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { items?: EligibilityItem[] };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message || "Could not load student fee reminder list.");
        return;
      }
      setItems(json.data?.items ?? []);
    } catch {
      setError("Network error while loading student reminder list.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = window.setTimeout(() => void loadEligibility(), 0);
    return () => window.clearTimeout(t);
  }, [loadEligibility]);

  async function updateConsent(
    studentId: string,
    studentName: string,
    mode: "grant" | "exclude" | "wrong_number"
  ) {
    setBusyId(studentId);
    setToast(null);
    setError(null);
    try {
      const body =
        mode === "grant"
          ? {
              consentStatus: "granted",
              contactVerified: true,
              optedOut: false,
              wrongNumber: false,
              allowedChannels: ["voice"],
              consentSource: "institute_admin_manual_verification",
            }
          : mode === "wrong_number"
            ? {
                consentStatus: "wrong_number",
                contactVerified: false,
                optedOut: false,
                wrongNumber: true,
              }
            : {
                consentStatus: "withdrawn",
                contactVerified: false,
                optedOut: true,
                wrongNumber: false,
              };

      const res = await fetch(
        `/api/su/voice-ai/integration/consent/${encodeURIComponent(studentId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const json = (await res.json()) as { ok?: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        setError(json.error?.message || "Permission denied or failed to update consent.");
        return;
      }
      setToast(
        mode === "grant"
          ? `${studentName}: Consent verified & enabled for reminders.`
          : mode === "wrong_number"
            ? `${studentName}: Marked as wrong number & suppressed.`
            : `${studentName}: Excluded (opted out) from reminders.`
      );
      await loadEligibility();
    } catch {
      setError("Network error while updating student consent status.");
    } finally {
      setBusyId(null);
    }
  }

  function openInstantCall(item: EligibilityItem) {
    setSelectedStudent(item);
    setCallConvId(null);
    setCallLog([
      {
        id: `init_${item.student.studentId}`,
        role: "ai",
        text: `Namaste! Main CertiDesk AI Assistant hoon (Simulated Test Mode). ${item.student.displayName} ke pending fee ₹${(item.overduePaise / 100).toLocaleString("en-IN")} ke baare mein kya poochna hai?`,
      },
    ]);
    setTab("call");
  }

  async function sendSimulatedCallMessage() {
    const text = callInput.trim();
    if (!text || callBusy) return;
    setCallInput("");
    setCallBusy(true);
    setCallLog((prev) => [...prev, { id: `u_${Date.now()}`, role: "admin", text }]);

    try {
      let cid = callConvId;
      if (!cid) {
        const cRes = await fetch("/api/su/voice-ai/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ timezone: "Asia/Kolkata" }),
        });
        const cJson = (await cRes.json()) as { ok?: boolean; data?: { session_id?: string } };
        if (!cRes.ok || !cJson.ok || !cJson.data?.session_id) {
          setCallLog((prev) => [
            ...prev,
            {
              id: `e_${Date.now()}`,
              role: "ai",
              text: "Note: Full AI conversation test requires Super Admin Voice Studio session. Please ensure the Python Voice AI backend is running on port 8090.",
            },
          ]);
          return;
        }
        cid = cJson.data.session_id;
        setCallConvId(cid);
      }

      const mRes = await fetch(
        `/api/su/voice-ai/conversations/${encodeURIComponent(cid)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language_hint: callLang }),
        }
      );
      const mJson = (await mRes.json()) as {
        ok?: boolean;
        data?: { reply?: string; intent_result?: { primary_intent?: string } };
      };
      if (mRes.ok && mJson.ok && mJson.data?.reply) {
        const reply = mJson.data.reply;
        setCallLog((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "ai",
            text: reply,
            intent: mJson.data?.intent_result?.primary_intent,
          },
        ]);
        if (speakReplies && typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(reply);
          utter.lang = callLang === "hi" ? "hi-IN" : "en-IN";
          window.speechSynthesis.speak(utter);
        }
      }
    } finally {
      setCallBusy(false);
    }
  }

  const eligibleItems = items.filter((i) => i.eligibility.eligible);
  const excludedItems = items.filter((i) => !i.eligibility.eligible);
  const totalOverduePaise = items.reduce((sum, i) => sum + Math.max(0, i.overduePaise), 0);
  const consentMissingCount = items.filter(
    (i) => i.eligibility.category === "consent_missing"
  ).length;

  const filteredItems = items.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.student.displayName.toLowerCase().includes(q) ||
      item.student.studentCode.toLowerCase().includes(q) ||
      item.student.courseName.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (filterCat === "all") return true;
    if (filterCat === "eligible") return item.eligibility.eligible;
    return item.eligibility.category === filterCat;
  });

  const navTabs: Array<{
    id: AdminVoiceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "list", label: "Call List & Exclusions", icon: Users },
    { id: "call", label: "Instant AI Call", icon: PhoneCall },
    { id: "queue", label: "Review Queue", icon: ClipboardCheck },
    { id: "settings", label: "Settings & Safety", icon: Settings },
  ];

  return (
    <div className="space-y-5">
      {/* Safety Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          AI Voice Control Center — Sandbox / Preview Mode. Real phone calls stay disabled until
          telecom & DLT setup is completed.
        </div>
        <Badge variant="danger">
          <PhoneOff className="mr-1 h-3 w-3" /> Outbound Calling: Disabled
        </Badge>
      </div>

      {/* Quick Tab Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b pb-3">
        {navTabs.map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            size="sm"
            variant={tab === id ? "primary" : "outline"}
            onClick={() => setTab(id)}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </Button>
        ))}
      </div>

      {toast && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* TAB 1: DASHBOARD */}
      {tab === "dashboard" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium">Students Evaluated</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold">{items.length}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium">Eligible (Consent Verified)</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold text-emerald-600">
                {eligibleItems.length}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium">Excluded / Missing Consent</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold text-amber-600">
                {excludedItems.length}{" "}
                <span className="text-muted text-xs font-normal">
                  ({consentMissingCount} need consent)
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs font-medium">Total Overdue (Evaluated)</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold">
                ₹{(totalOverduePaise / 100).toLocaleString("en-IN")}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Card className="border-primary/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">1. Approve / Exclude Students</CardTitle>
                <CardDescription className="text-xs">
                  Verify parent consent or exclude any student from AI fee reminders in one click.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button size="sm" variant="primary" onClick={() => setTab("list")}>
                  <Users className="h-3.5 w-3.5" /> Open Call List
                </Button>
              </CardContent>
            </Card>
            <Card className="border-primary/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">2. Test Instant AI Call</CardTitle>
                <CardDescription className="text-xs">
                  Pick any student and simulate a live Hindi, Hinglish, or English AI call safely.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button size="sm" variant="outline" onClick={() => setTab("call")}>
                  <PhoneCall className="h-3.5 w-3.5" /> Open Call Simulator
                </Button>
              </CardContent>
            </Card>
            <Card className="border-primary/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">3. Review AI Proposals</CardTitle>
                <CardDescription className="text-xs">
                  Approve or reject proposed callbacks, promises, and disputes without changing fees.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button size="sm" variant="outline" onClick={() => setTab("queue")}>
                  <ClipboardCheck className="h-3.5 w-3.5" /> Open Review Queue
                </Button>
              </CardContent>
            </Card>
          </div>

          <ActionReviewQueue />
        </div>
      )}

      {/* TAB 2: CALL LIST & EXCLUSIONS */}
      {tab === "list" && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-sm">
                Student Call List & Exclusions ({filteredItems.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Verify consent to allow reminders, exclude (opt-out) any student, or mark wrong
                number.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void loadEligibility()}
              disabled={loading}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search className="text-muted absolute left-2.5 top-2 h-3.5 w-3.5" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search student name, code, or course..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "all", label: "All" },
                  { id: "eligible", label: "Eligible" },
                  { id: "consent_missing", label: "Consent Missing" },
                  { id: "opted_out", label: "Excluded" },
                  { id: "status_excluded", label: "Status Excluded" },
                ].map((f) => (
                  <Button
                    key={f.id}
                    size="sm"
                    variant={filterCat === f.id ? "primary" : "outline"}
                    onClick={() => setFilterCat(f.id)}
                  >
                    {f.label}
                  </Button>
                ))}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <p className="text-muted py-4 text-center">No matching students found.</p>
            ) : (
              <div className="space-y-2">
                {filteredItems.map((item) => (
                  <div
                    key={item.student.studentId}
                    className="border-border flex flex-col gap-3 rounded-lg border p-3 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-semibold">
                        <span>{item.student.displayName}</span>
                        <Badge variant="outline">{item.student.studentCode}</Badge>
                        <Badge variant="outline">{item.student.status}</Badge>
                        <span className="font-mono text-foreground">
                          ₹{(item.overduePaise / 100).toLocaleString("en-IN")}
                        </span>
                        <Badge variant={item.eligibility.eligible ? "success" : "warning"}>
                          {item.eligibility.category}
                        </Badge>
                      </div>
                      <p className="text-muted text-[11px]">
                        {item.eligibility.reasons.join(" ")}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === item.student.studentId}
                        onClick={() =>
                          void updateConsent(
                            item.student.studentId,
                            item.student.displayName,
                            "grant"
                          )
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        Verify & Allow
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === item.student.studentId}
                        onClick={() =>
                          void updateConsent(
                            item.student.studentId,
                            item.student.displayName,
                            "exclude"
                          )
                        }
                      >
                        <Ban className="h-3.5 w-3.5 text-amber-600" />
                        Exclude
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === item.student.studentId}
                        onClick={() =>
                          void updateConsent(
                            item.student.studentId,
                            item.student.displayName,
                            "wrong_number"
                          )
                        }
                      >
                        Wrong #
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => openInstantCall(item)}
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        Test AI Call
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: INSTANT AI CALL (SIMULATED) */}
      {tab === "call" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-4">
            <CardHeader>
              <CardTitle className="text-sm">Select Student (Simulated Call)</CardTitle>
              <CardDescription className="text-xs">
                Runs safely in browser sandbox — no real phone call is placed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="text-muted font-medium">Language</label>
                <select
                  value={callLang}
                  onChange={(e) => setCallLang(e.target.value as "hinglish" | "hi" | "en")}
                  className="border-border bg-background w-full rounded-md border px-2.5 py-1.5 text-xs"
                >
                  <option value="hinglish">Hinglish</option>
                  <option value="hi">Hindi (Devanagari)</option>
                  <option value="en">English</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={speakReplies}
                  onChange={(e) => setSpeakReplies(e.target.checked)}
                />
                <Volume2 className="h-3.5 w-3.5" /> Browser voice playback
              </label>
              <div className="max-h-[300px] space-y-1.5 overflow-y-auto pt-1">
                {items.map((item) => (
                  <button
                    key={item.student.studentId}
                    type="button"
                    onClick={() => openInstantCall(item)}
                    className={`w-full rounded border p-2 text-left transition ${
                      selectedStudent?.student.studentId === item.student.studentId
                        ? "border-primary bg-primary/5"
                        : "border-border hover:bg-muted/30"
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{item.student.displayName}</span>
                      <span className="font-mono">
                        ₹{(item.overduePaise / 100).toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="text-muted text-[10px]">
                      {item.student.studentCode} • {item.eligibility.category}
                    </div>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <PhoneCall className="h-4 w-4 text-primary" />
                {selectedStudent
                  ? `Simulated AI Call — ${selectedStudent.student.displayName}`
                  : "Simulated AI Call Console"}
              </CardTitle>
              <CardDescription className="text-xs">
                Try: &ldquo;Fee kitni baki hai?&rdquo;, &ldquo;Main kal ₹500 pay kar dunga&rdquo;,
                &ldquo;Call mat karo&rdquo;.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="border-border bg-muted/20 h-[300px] space-y-2.5 overflow-y-auto rounded-md border p-3">
                {callLog.length === 0 ? (
                  <p className="text-muted">Left panel se koi student select karke call start karo.</p>
                ) : (
                  callLog.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.role === "admin" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-lg px-3 py-2 ${
                          m.role === "admin"
                            ? "bg-primary text-white"
                            : "border-border bg-background border"
                        }`}
                      >
                        <p>{m.text}</p>
                        {m.intent && (
                          <div className="text-muted mt-1 text-[10px]">intent: {m.intent}</div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="flex gap-2">
                <Input
                  value={callInput}
                  onChange={(e) => setCallInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void sendSimulatedCallMessage();
                    }
                  }}
                  placeholder="Recipient ki tarah message type karo..."
                  disabled={callBusy}
                  className="text-xs"
                />
                <Button
                  size="sm"
                  variant="primary"
                  disabled={callBusy || !callInput.trim()}
                  onClick={() => void sendSimulatedCallMessage()}
                >
                  <Send className="h-3.5 w-3.5" /> Send
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: ACTION REVIEW QUEUE */}
      {tab === "queue" && <ActionReviewQueue />}

      {/* TAB 5: SETTINGS & SAFETY */}
      {tab === "settings" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Institute AI Safety & Policy Status</CardTitle>
            <CardDescription className="text-xs">
              Mandatory privacy, consent, and telecom safeguards are enforced automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="border-border flex items-center justify-between rounded border p-3">
              <div>
                <div className="font-semibold">Real Outbound Telephone Calling</div>
                <p className="text-muted">
                  Locked disabled until approved telephony provider & DLT onboarding complete.
                </p>
              </div>
              <Badge variant="danger">DISABLED</Badge>
            </div>
            <div className="border-border flex items-center justify-between rounded border p-3">
              <div>
                <div className="font-semibold">Explicit Consent & Opt-Out Enforcement</div>
                <p className="text-muted">
                  Excluded, wrong-number, disputed, and dropped students are never auto-targeted.
                </p>
              </div>
              <Badge variant="success">LOCKED ON</Badge>
            </div>
            <div className="border-border flex items-center justify-between rounded border p-3">
              <div>
                <div className="font-semibold">Authoritative Fee Ledger Protection</div>
                <p className="text-muted">
                  AI can only propose follow-ups; fee balances are never modified by voice claims.
                </p>
              </div>
              <Badge variant="success">PROTECTED</Badge>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
