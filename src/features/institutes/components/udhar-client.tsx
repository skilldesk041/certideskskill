"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Download,
  ExternalLink,
  MessageSquare,
  Printer,
  RefreshCw,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  computeAccountStatus,
  computeDueSummary,
  csvEscapeUdhar,
  followupStatuses,
  personCategories,
  reminderText,
  type Due,
  type Followup,
  type Person,
  type Posting,
  type UdharAccountStatus,
} from "@/lib/udhar";

type Permissions = Record<"manage" | "post" | "reverse" | "followup" | "export", boolean>;
type AgingBuckets = {
  notYetDue: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  over90: number;
};
type Overview = {
  people: Person[];
  next: string | null;
  today: string;
  openDues?: Due[];
  aging?: AgingBuckets;
  accounts: { id: string; name: string }[];
  followups: Followup[];
  message: string;
  metrics: Record<string, number>;
};
type Profile = {
  person: Person;
  transactions: Posting[];
  nextTransaction: string | null;
  dues: Due[];
  followups: Followup[];
  message: string;
};

type MainTab =
  "all" | "pending" | "overdue" | "due_today" | "followups" | "settled" | "reports";

type ProfileTab = "overview" | "transactions" | "schedule" | "followups";

const TABS: Array<{ id: MainTab; label: string }> = [
  { id: "all", label: "All Accounts" },
  { id: "pending", label: "Pending Dues" },
  { id: "overdue", label: "Overdue" },
  { id: "due_today", label: "Due Today" },
  { id: "followups", label: "Follow-ups" },
  { id: "settled", label: "Settled Accounts" },
  { id: "reports", label: "Reports" },
];

const STATUS_BADGE: Record<UdharAccountStatus, BadgeVariant> = {
  Overdue: "danger",
  "Due Today": "warning",
  "Partially Paid": "primary",
  Active: "primary",
  Settled: "success",
  "No Due Date": "default",
};

const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    paise / 100
  );

const api = "/api/institute/udhar";
const methods = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "card", label: "Card / Cheque" },
];

const localTime = (value: string) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const dueDay = (date: string) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.error?.message || "Could not complete the request.");
  }
  return result.data as T;
}

export function UdharClient({ permissions }: { permissions: Permissions }) {
  const [data, setData] = useState<Overview>();
  const [profile, setProfile] = useState<Profile>();
  const [person, setPerson] = useState("");
  const [activeTab, setActiveTab] = useState<MainTab>("all");
  const [profileTab, setProfileTab] = useState<ProfileTab>("overview");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "outstanding" | "due" | "updated">(
    "updated"
  );
  const [after, setAfter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState<
    "person" | "give" | "recover" | "followup" | "template" | null
  >(null);
  const [editFollowup, setEditFollowup] = useState<Followup>();
  const [history, setHistory] = useState<{ id: string; rows: Followup[] }>();
  const [editingPerson, setEditingPerson] = useState(false);
  const [month, setMonth] = useState("");
  const [calendarDay, setCalendarDay] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [requestId, setRequestId] = useState("");
  const formDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (form && !formDialog.current?.open) formDialog.current?.showModal();
  }, [form]);

  // Debounced search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (search !== query) {
        setAfter("");
        setQuery(search);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, query]);

  const serverStatus =
    activeTab === "settled"
      ? "settled"
      : activeTab === "pending" || activeTab === "overdue" || activeTab === "due_today"
        ? "outstanding"
        : "all";

  const load = useCallback(async () => {
    const params = new URLSearchParams({
      q: query,
      status: serverStatus,
      ...(after ? { after } : {}),
    });
    return Promise.all([
      request<Overview>(api + "?" + params),
      person
        ? request<Profile>(api + "?person=" + encodeURIComponent(person))
        : undefined,
    ]);
  }, [query, after, person, serverStatus]);

  useEffect(() => {
    let live = true;
    void load()
      .then(([overview, detail]) => {
        if (live) {
          setData(overview);
          setProfile(detail);
          setError("");
        }
      })
      .catch((e) => {
        if (live)
          setError(e instanceof Error ? e.message : "Failed to load Udhar Khata.");
      })
      .finally(() => {
        if (live) setRefreshing(false);
      });
    return () => {
      live = false;
    };
  }, [load]);

  function open(next: typeof form, targetPersonId?: string) {
    if (targetPersonId) setPerson(targetPersonId);
    setForm(next);
    setRequestId(crypto.randomUUID());
    setError("");
    if (next !== "followup") setEditFollowup(undefined);
  }

  async function mutate(payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ id: string }>(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (payload.action === "person") setPerson(result.id);
      const [overview, detail] = await load();
      setData(overview);
      setProfile(detail);
      setForm(null);
      setEditFollowup(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields);
    if (form === "give" || form === "recover") {
      const amount = String(fields.get("amount") ?? "");
      if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
        setError("Enter an amount with up to two decimal places.");
        return;
      }
      const chosenPerson = String(values.personId || person);
      if (!chosenPerson) {
        setError("Please select a person first.");
        return;
      }
      const file = fields.get("file");
      if (file instanceof File && file.size > 250000) {
        setError("Choose an image smaller than 250 KB.");
        return;
      }
      let proof: string | undefined;
      if (file instanceof File && file.size) {
        try {
          proof = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        } catch {
          setError("Could not read payment proof.");
          return;
        }
      }
      delete values.file;
      await mutate({
        ...values,
        action: form,
        requestId,
        personId: chosenPerson,
        amountPaise: Math.round(Number(amount) * 100),
        proof,
      });
    } else if (form === "followup") {
      await mutate({
        ...values,
        action: form,
        personId: person,
        followupId: editFollowup?.id,
        scheduledAt: new Date(String(values.scheduledAt)).toISOString(),
        remindMinutes: Number(values.remindMinutes),
      });
    } else if (form === "person") {
      await mutate({
        ...values,
        action: form,
        personId: fields.get("edit") ? person : undefined,
        category: values.category ? String(values.category) : undefined,
      });
    } else {
      await mutate({ ...values, action: form });
    }
  }

  const today = data?.today || "";
  const openDuesByPerson = useMemo(() => {
    const map = new Map<string, Due[]>();
    for (const d of data?.openDues ?? []) {
      const list = map.get(d.personId) ?? [];
      list.push(d);
      map.set(d.personId, list);
    }
    return map;
  }, [data?.openDues]);

  const nextFollowupByPerson = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of data?.followups ?? []) {
      if (f.status === "Completed") continue;
      const existing = map.get(f.personId);
      if (!existing || f.scheduledAt < existing) {
        map.set(f.personId, f.scheduledAt.slice(0, 10));
      }
    }
    return map;
  }, [data?.followups]);

  const enrichedPeople = useMemo(() => {
    if (!data) return [];
    return data.people
      .map((p) => {
        const dues = openDuesByPerson.get(p.id) ?? [];
        const summary = computeDueSummary(dues, today);
        const status = computeAccountStatus(p, dues, today);
        const outstanding = Math.max(0, p.given - p.recovered);
        return {
          ...p,
          outstanding,
          overdue: summary.overdue,
          dueToday: summary.dueToday,
          upcoming: summary.upcoming,
          nextDueDate: summary.nextDueDate,
          nextFollowup: nextFollowupByPerson.get(p.id) || "",
          status,
        };
      })
      .filter((p) => {
        if (categoryFilter && p.category !== categoryFilter) return false;
        if (activeTab === "overdue") return p.overdue > 0;
        if (activeTab === "due_today") return p.dueToday > 0;
        if (activeTab === "pending") return p.outstanding > 0;
        if (activeTab === "settled") return p.status === "Settled";
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "name") return a.name.localeCompare(b.name);
        if (sortBy === "outstanding") return b.outstanding - a.outstanding;
        if (sortBy === "due") {
          return (a.nextDueDate || "9999").localeCompare(b.nextDueDate || "9999");
        }
        return (b.updatedAt || "").localeCompare(a.updatedAt || "");
      });
  }, [
    data,
    openDuesByPerson,
    nextFollowupByPerson,
    today,
    categoryFilter,
    activeTab,
    sortBy,
  ]);

  const details = profile?.person.id === person ? profile : undefined;
  const profileDueSummary = useMemo(
    () => (details ? computeDueSummary(details.dues, today) : null),
    [details, today]
  );
  const profileStatus = useMemo(
    () => (details ? computeAccountStatus(details.person, details.dues, today) : null),
    [details, today]
  );

  // Chronological running balance for transaction ledger
  const transactionsWithBalance = useMemo(() => {
    if (!details) return [];
    const asc = [...details.transactions].sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)
    );
    let balance = 0;
    const withBal = asc.map((t) => {
      balance += t.receivableDelta;
      return { ...t, runningBalance: balance };
    });
    return withBal.reverse();
  }, [details]);

  const activeMonth = month || data?.today.slice(0, 7) || "";
  const monthStart = new Date(activeMonth + "-01T00:00:00Z");
  const monthLength = Number.isNaN(monthStart.getTime())
    ? 0
    : new Date(
        Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)
      ).getUTCDate();

  const exportCsv = () => {
    const header = [
      "Name",
      "Mobile",
      "Category",
      "Total Given (INR)",
      "Recovered (INR)",
      "Outstanding (INR)",
      "Due Date",
      "Status",
      "Next Follow-up",
    ];
    const rows = enrichedPeople.map((p) => [
      p.name,
      p.mobile,
      p.category || "",
      (p.given / 100).toFixed(2),
      (p.recovered / 100).toFixed(2),
      (p.outstanding / 100).toFixed(2),
      p.nextDueDate || "",
      p.status,
      p.nextFollowup || "",
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvEscapeUdhar).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `udhar-khata-${today || "export"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = async () => {
    const { utils, writeFile } = await import("xlsx");
    const wb = utils.book_new();
    const sheet = utils.json_to_sheet(
      enrichedPeople.map((p) => ({
        Name: p.name,
        Mobile: p.mobile,
        Category: p.category || "",
        "Total Given (INR)": p.given / 100,
        "Recovered (INR)": p.recovered / 100,
        "Outstanding (INR)": p.outstanding / 100,
        "Due Date": p.nextDueDate || "",
        Status: p.status,
        "Next Follow-up": p.nextFollowup || "",
      }))
    );
    utils.book_append_sheet(wb, sheet, "Udhar Ledger");
    writeFile(wb, `udhar-khata-${today || "export"}.xlsx`);
  };

  const followupRows = (items: Followup[]) =>
    items.length ? (
      <ul className="divide-border divide-y">
        {items.map((item) => {
          const isOverdue =
            item.status === "Pending" && Date.parse(item.scheduledAt) < Date.now();
          return (
            <li
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-xs"
            >
              <div className="space-y-0.5">
                <p className="text-foreground font-semibold">
                  {new Date(item.scheduledAt).toLocaleString("en-IN")}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={
                      isOverdue
                        ? "danger"
                        : item.status === "Completed"
                          ? "success"
                          : "warning"
                    }
                  >
                    {isOverdue ? "Overdue" : item.status}
                  </Badge>
                  {item.promisedDate && (
                    <span className="text-muted">Promised: {item.promisedDate}</span>
                  )}
                </div>
                {item.notes && <p className="text-muted break-words">{item.notes}</p>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (item.personId === person && permissions.followup) {
                      setEditFollowup(item);
                      open("followup");
                    } else {
                      setPerson(item.personId);
                      setProfileTab("followups");
                    }
                  }}
                >
                  {item.personId === person && permissions.followup ? "Update" : "Open"}
                </Button>
                {item.personId === person && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      if (history?.id === item.id) {
                        setHistory(undefined);
                        return;
                      }
                      try {
                        setHistory({
                          id: item.id,
                          rows: await request<Followup[]>(
                            api + "?" + new URLSearchParams({ person, history: item.id })
                          ),
                        });
                      } catch (e) {
                        setError(
                          e instanceof Error
                            ? e.message
                            : "Could not load contact history."
                        );
                      }
                    }}
                  >
                    History
                  </Button>
                )}
              </div>
              {history?.id === item.id && item.personId === person && (
                <ul className="bg-surface w-full rounded-lg p-2.5 text-[11px]">
                  {history.rows.map((row) => (
                    <li key={row.updatedAt} className="py-1">
                      {new Date(row.updatedAt).toLocaleString("en-IN")} · {row.status}
                      {row.notes ? " · " + row.notes : ""}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    ) : (
      <p className="text-muted py-3 text-xs">No follow-ups scheduled.</p>
    );

  const aging = data?.aging ?? {
    notYetDue: 0,
    days1to30: 0,
    days31to60: 0,
    days61to90: 0,
    over90: 0,
  };
  const recoveryPct = data?.metrics.recovery ?? 0;

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      {/* Clean Page Header */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
            Udhar Khata
          </h1>
          <p className="text-muted text-sm">
            Manage receivables, repayments and payment follow-ups.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {permissions.post && (
            <>
              <Button
                size="sm"
                leftIcon={<ArrowUpRight className="h-4 w-4" />}
                onClick={() => open("give")}
              >
                Add Udhar
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<ArrowDownLeft className="h-4 w-4" />}
                onClick={() => open("recover")}
              >
                Record Recovery
              </Button>
            </>
          )}
          {permissions.manage && (
            <>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<UserPlus className="h-4 w-4" />}
                onClick={() => {
                  setEditingPerson(false);
                  open("person");
                }}
              >
                Add Person
              </Button>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<MessageSquare className="h-4 w-4" />}
                onClick={() => open("template")}
              >
                WhatsApp Template
              </Button>
            </>
          )}
          {permissions.export && (
            <Button
              size="sm"
              variant="outline"
              disabled={!enrichedPeople.length}
              leftIcon={<Download className="h-4 w-4" />}
              onClick={exportCsv}
            >
              Export
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            loading={refreshing}
            onClick={() => {
              setRefreshing(true);
              void load()
                .then(([o, d]) => {
                  setData(o);
                  setProfile(d);
                })
                .catch((e) =>
                  setError(e instanceof Error ? e.message : "Refresh failed.")
                )
                .finally(() => setRefreshing(false));
            }}
            aria-label="Refresh ledger"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {error && (
        <p
          role="alert"
          className="bg-danger-soft text-danger rounded-xl border border-red-200 px-4 py-2.5 text-sm dark:border-red-800/60"
        >
          {error}
        </p>
      )}

      {!data && !error && (
        <div className="border-border bg-card text-muted rounded-xl border p-8 text-center text-sm">
          Loading Udhar Khata…
        </div>
      )}

      {data && (
        <>
          {/* Clean, Compact Primary Financial Summary Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: "Total Money Given",
                value: money(data.metrics.given ?? 0),
                tone: "text-foreground",
                tab: "all" as MainTab,
              },
              {
                label: "Total Money Recovered",
                value: money(data.metrics.recovered ?? 0),
                tone: "text-success",
                tab: "settled" as MainTab,
              },
              {
                label: "Outstanding Balance",
                value: money(data.metrics.outstanding ?? 0),
                tone: "text-foreground",
                tab: "pending" as MainTab,
              },
              {
                label: "Overdue Amount",
                value: money(data.metrics.overdue ?? 0),
                tone: "text-danger",
                tab: "overdue" as MainTab,
              },
              {
                label: "Due Today",
                value: money(data.metrics.dueToday ?? 0),
                tone: "text-warning",
                tab: "due_today" as MainTab,
              },
              {
                label: "Active Debtors",
                value: String(data.metrics.active ?? 0),
                tone: "text-primary",
                tab: "pending" as MainTab,
              },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => {
                  setAfter("");
                  setActiveTab(card.tab);
                }}
                className="border-border bg-card hover:border-primary/50 cursor-pointer rounded-xl border px-3.5 py-3 text-left shadow-xs transition"
              >
                <p className="text-muted text-[11px] font-medium">{card.label}</p>
                <p className={`mt-1 text-lg font-bold tabular-nums ${card.tone}`}>
                  {card.value}
                </p>
              </button>
            ))}
          </div>

          {/* Compact Secondary Metrics Bar */}
          <div className="border-border bg-card flex flex-wrap items-center justify-between gap-4 rounded-xl border px-4 py-2.5 text-xs shadow-xs">
            <div className="flex flex-wrap items-center gap-5">
              <span>
                <span className="text-muted">Upcoming:</span>{" "}
                <strong className="text-foreground tabular-nums">
                  {money(data.metrics.upcoming ?? 0)}
                </strong>
              </span>
              <span>
                <span className="text-muted">Pending Follow-ups:</span>{" "}
                <strong className="text-foreground tabular-nums">
                  {data.metrics.pending ?? 0}
                </strong>
              </span>
              <span>
                <span className="text-muted">Settled Accounts:</span>{" "}
                <strong className="text-success tabular-nums">
                  {data.metrics.settled ?? 0}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-muted">Recovery Rate</span>
              <div className="bg-surface h-2 w-24 overflow-hidden rounded-full">
                <div
                  className="h-full bg-emerald-600"
                  style={{ width: `${Math.min(100, Math.max(0, recoveryPct))}%` }}
                />
              </div>
              <strong className="text-foreground tabular-nums">{recoveryPct}%</strong>
            </div>
          </div>

          {/* Main Navigation Tabs */}
          <nav
            aria-label="Udhar Khata views"
            className="border-border flex flex-wrap gap-1 border-b"
          >
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setAfter("");
                    setActiveTab(t.id);
                  }}
                  className={`border-b-2 px-3.5 py-2 text-sm font-medium whitespace-nowrap transition ${
                    active
                      ? "border-primary text-primary font-semibold"
                      : "text-muted hover:text-foreground border-transparent"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>

          {/* PEOPLE LEDGER TABLE (All / Pending / Overdue / Due Today / Settled) */}
          {activeTab !== "followups" && activeTab !== "reports" && (
            <div className="space-y-4">
              <div className="border-border bg-card grid grid-cols-1 items-end gap-3 rounded-xl border p-3.5 shadow-xs sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto]">
                <div className="relative">
                  <label className="text-foreground mb-1.5 block text-xs font-medium">
                    Search Name or Mobile
                  </label>
                  <Search className="text-muted pointer-events-none absolute bottom-2.5 left-3 h-4 w-4" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search person or mobile…"
                    className="pl-9"
                  />
                </div>
                <Select
                  label="Category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  options={[
                    { label: "All Categories", value: "" },
                    ...personCategories.map((c) => ({ label: c, value: c })),
                  ]}
                />
                <Select
                  label="Sort By"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(
                      e.target.value as "name" | "outstanding" | "due" | "updated"
                    )
                  }
                  options={[
                    { label: "Last Activity", value: "updated" },
                    { label: "Highest Outstanding", value: "outstanding" },
                    { label: "Nearest Due Date", value: "due" },
                    { label: "Name (A–Z)", value: "name" },
                  ]}
                />
                {permissions.export && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!enrichedPeople.length}
                    onClick={() => void exportExcel()}
                  >
                    Excel
                  </Button>
                )}
              </div>

              <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
                <table className="divide-border w-full min-w-[860px] divide-y text-left text-sm">
                  <thead className="bg-surface text-muted text-xs font-semibold uppercase">
                    <tr>
                      <th className="px-4 py-3">Person</th>
                      <th className="px-3.5 py-3 text-right">Total Given</th>
                      <th className="px-3.5 py-3 text-right">Recovered</th>
                      <th className="px-3.5 py-3 text-right">Outstanding</th>
                      <th className="px-3.5 py-3">Due Date</th>
                      <th className="px-3.5 py-3">Status</th>
                      <th className="px-3.5 py-3">Next Follow-up</th>
                      <th className="px-3.5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {enrichedPeople.length === 0 ? (
                      <tr>
                        <td className="text-muted p-8 text-center" colSpan={8}>
                          No matching accounts found in this view.
                        </td>
                      </tr>
                    ) : (
                      enrichedPeople.map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => {
                            setPerson(p.id);
                            setProfileTab("overview");
                          }}
                          className={`hover:bg-surface/60 cursor-pointer transition ${
                            person === p.id ? "bg-primary-soft/40" : ""
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="text-foreground font-semibold">{p.name}</p>
                            <p className="text-muted text-xs">
                              {p.mobile}
                              {p.category ? ` · ${p.category}` : ""}
                            </p>
                          </td>
                          <td className="px-3.5 py-3 text-right font-medium tabular-nums">
                            {money(p.given)}
                          </td>
                          <td className="text-success px-3.5 py-3 text-right font-medium tabular-nums">
                            {money(p.recovered)}
                          </td>
                          <td className="px-3.5 py-3 text-right font-bold tabular-nums">
                            <span
                              className={
                                p.overdue > 0
                                  ? "text-danger"
                                  : p.outstanding > 0
                                    ? "text-foreground"
                                    : "text-success"
                              }
                            >
                              {money(p.outstanding)}
                            </span>
                          </td>
                          <td className="text-muted px-3.5 py-3 font-mono text-xs">
                            {p.nextDueDate || "—"}
                          </td>
                          <td className="px-3.5 py-3">
                            <Badge variant={STATUS_BADGE[p.status]}>{p.status}</Badge>
                          </td>
                          <td className="text-muted px-3.5 py-3 font-mono text-xs">
                            {p.nextFollowup || "—"}
                          </td>
                          <td
                            className="px-3.5 py-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              {permissions.post && p.outstanding > 0 && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => open("recover", p.id)}
                                >
                                  Recover
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setPerson(p.id);
                                  setProfileTab("overview");
                                }}
                              >
                                View
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {(after || data.next) && (
                <div className="flex justify-end gap-2">
                  {after && (
                    <Button size="sm" variant="outline" onClick={() => setAfter("")}>
                      First Page
                    </Button>
                  )}
                  {data.next && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAfter(data.next!)}
                    >
                      Next Page
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* FOLLOW-UPS TAB */}
          {activeTab === "followups" && (
            <div className="border-border bg-card space-y-4 rounded-xl border p-4 shadow-xs sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-foreground text-base font-bold">
                    Follow-up Calendar
                  </h2>
                  <p className="text-muted text-xs">
                    Click a date to filter follow-ups scheduled for that day.
                  </p>
                </div>
                <div className="w-44">
                  <Input
                    label="Month"
                    type="month"
                    value={activeMonth}
                    onChange={(e) => {
                      setMonth(e.target.value);
                      setCalendarDay("");
                    }}
                  />
                </div>
              </div>
              <div
                className="grid grid-cols-7 gap-1 text-center text-xs"
                aria-label="Calendar days"
              >
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                  <span key={day} className="text-muted py-1.5 font-semibold">
                    {day}
                  </span>
                ))}
                {Array.from({ length: monthStart.getUTCDay() }, (_, index) => (
                  <span key={"blank-" + index} />
                ))}
                {Array.from({ length: monthLength }, (_, index) => {
                  const day = activeMonth + "-" + String(index + 1).padStart(2, "0");
                  const pendingCount = data.followups.filter(
                    (f) => dueDay(f.scheduledAt) === day
                  ).length;
                  const isSelected = calendarDay === day;
                  const isToday = day === today;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setCalendarDay(isSelected ? "" : day)}
                      className={`border-border hover:bg-surface min-h-10 rounded-lg border px-1 text-xs transition ${
                        isSelected
                          ? "border-primary bg-primary-soft text-primary font-bold"
                          : isToday
                            ? "border-primary/50 font-semibold"
                            : ""
                      }`}
                    >
                      {index + 1}
                      {pendingCount > 0 && (
                        <span className="text-primary block text-[10px] font-bold">
                          {pendingCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="grid gap-4 border-t pt-4 sm:grid-cols-3">
                <div>
                  <h3 className="text-foreground mb-1 text-xs font-bold uppercase">
                    Today ({today})
                  </h3>
                  {followupRows(
                    data.followups.filter((f) => dueDay(f.scheduledAt) === today)
                  )}
                </div>
                <div>
                  <h3 className="text-foreground mb-1 text-xs font-bold uppercase">
                    Upcoming
                  </h3>
                  {followupRows(
                    data.followups.filter((f) => dueDay(f.scheduledAt) > today)
                  )}
                </div>
                <div>
                  <h3 className="text-foreground mb-1 text-xs font-bold uppercase">
                    {calendarDay || activeMonth}
                  </h3>
                  {followupRows(
                    data.followups.filter((f) =>
                      dueDay(f.scheduledAt).startsWith(calendarDay || activeMonth)
                    )
                  )}
                </div>
              </div>
            </div>
          )}

          {/* REPORTS TAB */}
          {activeTab === "reports" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-foreground text-base font-bold">
                  Receivables Aging &amp; Recovery Summary
                </h2>
                <div className="flex gap-2">
                  {permissions.export && (
                    <>
                      <Button size="sm" variant="outline" onClick={exportCsv}>
                        Export CSV
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void exportExcel()}
                      >
                        Export Excel
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<Printer className="h-3.5 w-3.5" />}
                    onClick={() => window.print()}
                  >
                    Print Report
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  {
                    label: "Not Yet Due",
                    value: aging.notYetDue,
                    tone: "text-foreground",
                  },
                  {
                    label: "1–30 Days Overdue",
                    value: aging.days1to30,
                    tone: "text-warning",
                  },
                  {
                    label: "31–60 Days Overdue",
                    value: aging.days31to60,
                    tone: "text-warning",
                  },
                  {
                    label: "61–90 Days Overdue",
                    value: aging.days61to90,
                    tone: "text-danger",
                  },
                  { label: "90+ Days Overdue", value: aging.over90, tone: "text-danger" },
                ].map((bucket) => (
                  <div
                    key={bucket.label}
                    className="border-border bg-card rounded-xl border p-3.5 shadow-xs"
                  >
                    <p className="text-muted text-[11px] font-medium">{bucket.label}</p>
                    <p className={`mt-1 text-lg font-bold tabular-nums ${bucket.tone}`}>
                      {money(bucket.value)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="border-border bg-card space-y-3 rounded-xl border p-4 shadow-xs">
                <h3 className="text-foreground text-sm font-semibold">
                  Money Given vs Recovered
                </h3>
                {[
                  {
                    label: "Total Given",
                    value: data.metrics.given ?? 0,
                    pct: 100,
                    barClass: "bg-primary",
                  },
                  {
                    label: "Total Recovered",
                    value: data.metrics.recovered ?? 0,
                    pct: recoveryPct,
                    barClass: "bg-emerald-600",
                  },
                  {
                    label: "Outstanding",
                    value: data.metrics.outstanding ?? 0,
                    pct:
                      data.metrics.given && data.metrics.given > 0
                        ? Math.round(
                            ((data.metrics.outstanding ?? 0) / data.metrics.given) * 100
                          )
                        : 0,
                    barClass: "bg-amber-500",
                  },
                ].map((row) => (
                  <div key={row.label} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium">{row.label}</span>
                      <span className="font-semibold tabular-nums">
                        {money(row.value)}
                      </span>
                    </div>
                    <div className="bg-surface h-2.5 w-full overflow-hidden rounded-full">
                      <div
                        className={`h-full ${row.barClass}`}
                        style={{ width: `${Math.min(100, Math.max(0, row.pct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* RIGHT-SIDE ACCOUNT PROFILE DRAWER */}
          {person && (
            <div className="fixed inset-0 z-40 flex justify-end bg-black/40">
              <div className="bg-card border-border flex h-full w-full max-w-2xl flex-col border-l shadow-2xl">
                <div className="border-border flex items-start justify-between gap-3 border-b px-5 py-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-foreground text-lg font-bold">
                        {details?.person.name ?? "Loading account…"}
                      </h2>
                      {profileStatus && (
                        <Badge variant={STATUS_BADGE[profileStatus]}>
                          {profileStatus}
                        </Badge>
                      )}
                    </div>
                    {details && (
                      <p className="text-muted text-xs">
                        {details.person.mobile}
                        {details.person.category ? ` · ${details.person.category}` : ""}
                        {details.person.address ? ` · ${details.person.address}` : ""}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPerson("")}
                    className="text-muted hover:bg-surface hover:text-foreground rounded-lg p-1.5"
                    aria-label="Close profile drawer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {!details ? (
                  <div className="text-muted p-8 text-center text-sm">
                    Loading account details…
                  </div>
                ) : (
                  <>
                    {/* Drawer Quick Actions */}
                    <div className="border-border bg-surface/50 flex flex-wrap gap-2 border-b px-5 py-3">
                      {permissions.post && (
                        <>
                          <Button size="sm" onClick={() => open("give")}>
                            Add Udhar
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!profileDueSummary?.nextDueDate}
                            onClick={() => open("recover")}
                          >
                            Record Payment
                          </Button>
                        </>
                      )}
                      {permissions.followup && (
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<CalendarClock className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setEditFollowup(undefined);
                            open("followup");
                          }}
                        >
                          Follow-up
                        </Button>
                      )}
                      {permissions.manage && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingPerson(true);
                            open("person");
                          }}
                        >
                          Edit Person
                        </Button>
                      )}
                      <a
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                        href={
                          "https://wa.me/" +
                          (details.person.mobile.length === 10 ? "91" : "") +
                          details.person.mobile.replace(/^\+/, "") +
                          "?text=" +
                          encodeURIComponent(
                            reminderText(
                              details.message,
                              details.person,
                              profileDueSummary?.nextDueDate || ""
                            )
                          )
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> WhatsApp Reminder
                      </a>
                    </div>

                    {/* Drawer Tabs */}
                    <div className="border-border flex gap-1 border-b px-5">
                      {(
                        [
                          { id: "overview", label: "Overview" },
                          { id: "transactions", label: "Transactions" },
                          { id: "schedule", label: "Payment Schedule" },
                          { id: "followups", label: "Follow-ups" },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setProfileTab(t.id)}
                          className={`border-b-2 px-3 py-2 text-xs font-medium transition ${
                            profileTab === t.id
                              ? "border-primary text-primary font-semibold"
                              : "text-muted hover:text-foreground border-transparent"
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex-1 space-y-4 overflow-y-auto p-5">
                      {profileTab === "overview" && (
                        <div className="space-y-4">
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            {[
                              {
                                label: "Total Given",
                                value: money(details.person.given),
                              },
                              {
                                label: "Recovered",
                                value: money(details.person.recovered),
                                cls: "text-success",
                              },
                              {
                                label: "Outstanding",
                                value: money(
                                  Math.max(
                                    0,
                                    details.person.given - details.person.recovered
                                  )
                                ),
                                cls:
                                  (profileDueSummary?.overdue ?? 0) > 0
                                    ? "text-danger"
                                    : "",
                              },
                              {
                                label: "Overdue",
                                value: money(profileDueSummary?.overdue ?? 0),
                                cls: "text-danger",
                              },
                              {
                                label: "Next Due",
                                value: profileDueSummary?.nextDueDate || "—",
                              },
                              {
                                label: "Recovery %",
                                value: details.person.given
                                  ? `${Math.round(
                                      (details.person.recovered / details.person.given) *
                                        100
                                    )}%`
                                  : "0%",
                              },
                            ].map((item) => (
                              <div
                                key={item.label}
                                className="border-border rounded-lg border p-3"
                              >
                                <p className="text-muted text-[11px]">{item.label}</p>
                                <p
                                  className={`mt-0.5 text-sm font-bold tabular-nums ${item.cls ?? ""}`}
                                >
                                  {item.value}
                                </p>
                              </div>
                            ))}
                          </div>
                          {details.person.notes && (
                            <div className="border-border rounded-lg border p-3 text-xs">
                              <p className="text-muted mb-1 font-semibold">Notes</p>
                              <p className="whitespace-pre-wrap">
                                {details.person.notes}
                              </p>
                            </div>
                          )}
                          {permissions.export && (
                            <div className="border-border space-y-2 rounded-lg border p-3">
                              <p className="text-foreground text-xs font-semibold">
                                Account Statement Export
                              </p>
                              <div className="flex flex-wrap items-end gap-2">
                                <Input
                                  label="From"
                                  type="date"
                                  value={from}
                                  onChange={(e) => setFrom(e.target.value)}
                                />
                                <Input
                                  label="To"
                                  type="date"
                                  value={to}
                                  onChange={(e) => setTo(e.target.value)}
                                />
                                {["pdf", "xlsx"].map((format) => (
                                  <a
                                    key={format}
                                    target="_blank"
                                    rel="noopener"
                                    className={buttonVariants({
                                      variant: "outline",
                                      size: "sm",
                                    })}
                                    href={
                                      api +
                                      "?" +
                                      new URLSearchParams({
                                        person,
                                        format,
                                        ...(from ? { from } : {}),
                                        ...(to ? { to } : {}),
                                      })
                                    }
                                  >
                                    {format === "pdf" ? "PDF" : "Excel"}
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {profileTab === "transactions" && (
                        <div className="space-y-3">
                          {transactionsWithBalance.length === 0 ? (
                            <p className="text-muted text-sm">No transactions yet.</p>
                          ) : (
                            <div className="border-border overflow-x-auto rounded-lg border">
                              <table className="divide-border w-full min-w-[520px] divide-y text-left text-xs">
                                <thead className="bg-surface text-muted uppercase">
                                  <tr>
                                    <th className="px-3 py-2">Date</th>
                                    <th className="px-3 py-2">Type</th>
                                    <th className="px-3 py-2 text-right">Amount</th>
                                    <th className="px-3 py-2 text-right">Balance</th>
                                    <th className="px-3 py-2 text-right">Action</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-border divide-y">
                                  {transactionsWithBalance.map((entry) => (
                                    <tr key={entry.id}>
                                      <td className="px-3 py-2 font-mono">
                                        {entry.date}
                                      </td>
                                      <td className="px-3 py-2">
                                        <span className="font-medium capitalize">
                                          {entry.type === "give"
                                            ? "Udhar Given"
                                            : entry.type === "recover"
                                              ? "Payment Received"
                                              : "Reversal"}
                                        </span>
                                        <div className="text-muted text-[10px]">
                                          {entry.method}
                                          {entry.reference ? ` · ${entry.reference}` : ""}
                                          {entry.reversedBy ? " · Reversed" : ""}
                                        </div>
                                        {entry.notes && (
                                          <div className="text-muted text-[10px]">
                                            {entry.notes}
                                          </div>
                                        )}
                                      </td>
                                      <td
                                        className={`px-3 py-2 text-right font-semibold tabular-nums ${
                                          entry.type === "recover"
                                            ? "text-success"
                                            : entry.type === "give"
                                              ? "text-foreground"
                                              : "text-muted"
                                        }`}
                                      >
                                        {money(entry.amount)}
                                      </td>
                                      <td className="px-3 py-2 text-right font-medium tabular-nums">
                                        {money(entry.runningBalance)}
                                      </td>
                                      <td className="px-3 py-2 text-right">
                                        <div className="inline-flex gap-2">
                                          {entry.hasProof && (
                                            <a
                                              className="text-primary underline"
                                              href={
                                                api +
                                                "?" +
                                                new URLSearchParams({
                                                  person,
                                                  proof: entry.id,
                                                })
                                              }
                                              target="_blank"
                                              rel="noopener"
                                            >
                                              Proof
                                            </a>
                                          )}
                                          {permissions.reverse &&
                                            entry.type !== "reverse" &&
                                            !entry.reversedBy && (
                                              <button
                                                type="button"
                                                className="text-danger underline"
                                                disabled={busy}
                                                onClick={() => {
                                                  const reason = window.prompt(
                                                    "Enter a reason to reverse this transaction."
                                                  );
                                                  if (
                                                    reason?.trim() &&
                                                    window.confirm(
                                                      "Post a reversal and update the account balance?"
                                                    )
                                                  ) {
                                                    void mutate({
                                                      action: "reverse",
                                                      personId: person,
                                                      requestId: crypto.randomUUID(),
                                                      transactionId: entry.id,
                                                      notes: reason,
                                                    });
                                                  }
                                                }}
                                              >
                                                Reverse
                                              </button>
                                            )}
                                        </div>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                          {details.nextTransaction && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                try {
                                  const result = await request<Profile>(
                                    api +
                                      "?" +
                                      new URLSearchParams({
                                        person,
                                        transactionAfter: details.nextTransaction!,
                                      })
                                  );
                                  setProfile((current) =>
                                    current?.person.id === person
                                      ? {
                                          ...current,
                                          transactions: [
                                            ...current.transactions,
                                            ...result.transactions,
                                          ],
                                          nextTransaction: result.nextTransaction,
                                        }
                                      : current
                                  );
                                } catch (e) {
                                  setError(
                                    e instanceof Error
                                      ? e.message
                                      : "Could not load older transactions."
                                  );
                                }
                              }}
                            >
                              Load older transactions
                            </Button>
                          )}
                        </div>
                      )}

                      {profileTab === "schedule" && (
                        <div className="border-border overflow-x-auto rounded-lg border">
                          {details.dues.length === 0 ? (
                            <p className="text-muted p-4 text-xs">
                              No scheduled dues found.
                            </p>
                          ) : (
                            <table className="divide-border w-full divide-y text-left text-xs">
                              <thead className="bg-surface text-muted uppercase">
                                <tr>
                                  <th className="px-3 py-2">Due Date</th>
                                  <th className="px-3 py-2 text-right">Amount</th>
                                  <th className="px-3 py-2 text-right">Paid</th>
                                  <th className="px-3 py-2 text-right">Remaining</th>
                                  <th className="px-3 py-2">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-border divide-y">
                                {[...details.dues]
                                  .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                                  .map((d) => {
                                    const paid = Math.max(0, d.amount - d.remaining);
                                    const statusLabel =
                                      d.remaining === 0
                                        ? "Paid"
                                        : d.dueDate < today
                                          ? "Overdue"
                                          : d.dueDate === today
                                            ? "Due Today"
                                            : paid > 0
                                              ? "Partial"
                                              : "Upcoming";
                                    return (
                                      <tr key={d.id}>
                                        <td className="px-3 py-2 font-mono">
                                          {d.dueDate}
                                        </td>
                                        <td className="px-3 py-2 text-right tabular-nums">
                                          {money(d.amount)}
                                        </td>
                                        <td className="text-success px-3 py-2 text-right tabular-nums">
                                          {money(paid)}
                                        </td>
                                        <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                          {money(d.remaining)}
                                        </td>
                                        <td className="px-3 py-2">
                                          <Badge
                                            variant={
                                              statusLabel === "Paid"
                                                ? "success"
                                                : statusLabel === "Overdue"
                                                  ? "danger"
                                                  : statusLabel === "Due Today"
                                                    ? "warning"
                                                    : "primary"
                                            }
                                          >
                                            {statusLabel}
                                          </Badge>
                                        </td>
                                      </tr>
                                    );
                                  })}
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}

                      {profileTab === "followups" && followupRows(details.followups)}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Action Modal Dialog */}
      {form && (
        <dialog
          ref={formDialog}
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setForm(null);
          }}
          className="bg-card text-foreground border-border fixed inset-0 z-50 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-xl border p-5 shadow-2xl backdrop:bg-black/50"
        >
          <form
            key={form + String(editFollowup?.id) + person}
            className="space-y-3"
            onSubmit={submit}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {form === "person"
                  ? editingPerson
                    ? "Edit Person"
                    : "Add Person"
                  : form === "give"
                    ? "Add Udhar Transaction"
                    : form === "recover"
                      ? "Record Payment Recovery"
                      : form === "followup"
                        ? "Schedule Follow-up"
                        : "WhatsApp Reminder Template"}
              </h2>
              <button
                type="button"
                onClick={() => !busy && setForm(null)}
                className="text-muted hover:bg-surface rounded-lg p-1"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {error && (
              <p role="alert" className="text-danger text-sm">
                {error}
              </p>
            )}
            {form === "person" && (
              <>
                {editingPerson && <input type="hidden" name="edit" value="1" />}
                <Input
                  required
                  label="Full Name"
                  name="name"
                  defaultValue={editingPerson ? details?.person.name : undefined}
                />
                <Input
                  required
                  label="Mobile Number"
                  name="mobile"
                  type="tel"
                  defaultValue={editingPerson ? details?.person.mobile : undefined}
                />
                <Select
                  label="Category"
                  name="category"
                  defaultValue={editingPerson ? (details?.person.category ?? "") : ""}
                  options={[
                    { value: "", label: "Select category (optional)" },
                    ...personCategories.map((c) => ({ value: c, label: c })),
                  ]}
                />
                <Input
                  label="Address"
                  name="address"
                  defaultValue={editingPerson ? details?.person.address : undefined}
                />
                <Input
                  label="Notes"
                  name="notes"
                  defaultValue={editingPerson ? details?.person.notes : undefined}
                />
              </>
            )}
            {(form === "give" || form === "recover") && (
              <>
                {!data?.accounts.length && (
                  <p className="text-warning text-xs">
                    Create an active account in Accounts &amp; Cash/Bank first.
                  </p>
                )}
                <Select
                  required
                  label="Select Person"
                  name="personId"
                  defaultValue={person}
                  onChange={(e) => setPerson(e.target.value)}
                  options={[
                    { value: "", label: "Choose a person…" },
                    ...(data?.people.map((p) => ({
                      value: p.id,
                      label: `${p.name} (${p.mobile})`,
                    })) ?? []),
                  ]}
                />
                <Select
                  required
                  label="Cash or Bank Account"
                  name="accountId"
                  options={[
                    { value: "", label: "Select an account" },
                    ...(data?.accounts.map((a) => ({ value: a.id, label: a.name })) ??
                      []),
                  ]}
                />
                <Select required label="Payment Method" name="method" options={methods} />
                <Input
                  required
                  label="Amount (₹)"
                  name="amount"
                  type="number"
                  min=".01"
                  step=".01"
                />
                <Input
                  required
                  label="Transaction Date"
                  name="date"
                  type="date"
                  defaultValue={data?.today}
                />
                {form === "give" ? (
                  <Input
                    required
                    label="Expected Repayment Date"
                    name="dueDate"
                    type="date"
                  />
                ) : (
                  <Select
                    required
                    label="Allocate to Pending Due"
                    name="dueId"
                    options={(details?.dues ?? [])
                      .filter((d) => d.remaining > 0)
                      .map((d) => ({
                        value: d.id,
                        label: `${d.dueDate} · ${money(d.remaining)} remaining`,
                      }))}
                  />
                )}
                <Input label="Reference Number" name="reference" />
                <Input label="Remarks / Purpose" name="notes" />
                <Input
                  label="Supporting Image (PNG, JPEG, WebP · max 250 KB)"
                  name="file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                />
              </>
            )}
            {form === "followup" && (
              <>
                <Input
                  required
                  label="Date & Time"
                  name="scheduledAt"
                  type="datetime-local"
                  defaultValue={
                    editFollowup ? localTime(editFollowup.scheduledAt) : undefined
                  }
                />
                <Input
                  label="Promised Payment Date"
                  name="promisedDate"
                  type="date"
                  defaultValue={editFollowup?.promisedDate}
                />
                <Input
                  required
                  label="Remind Minutes Before"
                  name="remindMinutes"
                  type="number"
                  min="0"
                  max="10080"
                  defaultValue={editFollowup?.remindMinutes ?? 60}
                />
                <Select
                  label="Status"
                  name="status"
                  defaultValue={editFollowup?.status ?? "Pending"}
                  options={followupStatuses.map((s) => ({ value: s, label: s }))}
                />
                <Input
                  label="Conversation Notes"
                  name="notes"
                  defaultValue={editFollowup?.notes}
                />
              </>
            )}
            {form === "template" && (
              <>
                <p className="text-muted text-xs">
                  Placeholders: {"{{name}}, {{amount}}, {{due_date}}"}
                </p>
                <textarea
                  required
                  name="message"
                  aria-label="Reminder message"
                  maxLength={500}
                  defaultValue={data?.message}
                  className="border-border bg-background text-foreground min-h-28 w-full rounded-lg border p-2.5 text-sm"
                />
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setForm(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                loading={busy}
                disabled={
                  (form === "give" || form === "recover") && !data?.accounts.length
                }
              >
                Save
              </Button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
