"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  followupStatuses,
  reminderText,
  type Due,
  type Followup,
  type Person,
  type Posting,
} from "@/lib/udhar";

type Permissions = Record<"manage" | "post" | "reverse" | "followup" | "export", boolean>;
type Overview = {
  people: Person[];
  next: string | null;
  today: string;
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
const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    paise / 100
  );
const api = "/api/institute/udhar";
const methods = [
  ["cash", "Cash"],
  ["upi", "UPI"],
  ["bank_transfer", "Bank transfer"],
  ["card", "Card"],
].map(([value, label]) => ({ value: value!, label: label! }));
const localTime = (value: string) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  const result = await response.json();
  if (!response.ok || !result.ok)
    throw new Error(result.error?.message || "Could not complete the request.");
  return result.data as T;
}

export function UdharClient({ permissions }: { permissions: Permissions }) {
  const [data, setData] = useState<Overview>();
  const [profile, setProfile] = useState<Profile>();
  const [person, setPerson] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [after, setAfter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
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
  const [clock, setClock] = useState(() => Date.now());

  const load = useCallback(async () => {
    const params = new URLSearchParams({ q: query, status, ...(after ? { after } : {}) });
    return Promise.all([
      request<Overview>(api + "?" + params),
      person
        ? request<Profile>(api + "?person=" + encodeURIComponent(person))
        : undefined,
    ]);
  }, [query, after, person, status]);

  useEffect(() => {
    let live = true;
    void load()
      .then(([overview, detail]) => {
        if (live) {
          setData(overview);
          setProfile(detail);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    const timer = window.setInterval(() => {
      setClock(Date.now());
      void request<{ followups: Followup[] }>(api + "?reminders=1")
        .then((result) => {
          if (live)
            setData((current) =>
              current ? { ...current, followups: result.followups } : current
            );
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    }, 60000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [load]);

  function open(next: typeof form) {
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
      const file = fields.get("file");
      if (file instanceof File && file.size > 250000) {
        setError("Choose an image smaller than 250 KB.");
        return;
      }
      let proof;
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
        personId: person,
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
      });
    } else await mutate({ ...values, action: form });
  }

  const panel = "bg-card border-border min-w-0 rounded-xl border p-4 sm:p-5";
  const visible =
    data?.people.filter(
      (p) =>
        status === "all" ||
        (status === "outstanding"
          ? p.given > p.recovered
          : p.given > 0 && p.given === p.recovered)
    ) ?? [];
  const dueDay = (date: string) =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(date));
  const nextDue = profile?.dues
    .filter((d) => d.remaining > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]?.dueDate;
  const activeMonth = month || data?.today.slice(0, 7) || "";
  const monthStart = new Date(activeMonth + "-01T00:00:00Z");
  const monthLength = Number.isNaN(monthStart.getTime())
    ? 0
    : new Date(
        Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)
      ).getUTCDate();
  const details = profile?.person.id === person ? profile : undefined;
  const metrics = [
    {
      key: "given",
      label: "Total money given",
      currency: true,
      Icon: ArrowUpRight,
      cardClass:
        "border-blue-200/80 bg-gradient-to-br from-blue-50 to-indigo-50/60 dark:border-blue-800/50 dark:from-blue-950/50 dark:to-indigo-950/30",
      accentBar: "bg-blue-500",
      iconBox: "bg-blue-500/15 text-blue-600 dark:bg-blue-400/20 dark:text-blue-300",
      labelClass: "text-blue-800/80 dark:text-blue-200/80",
      valueClass: "text-blue-950 dark:text-blue-50",
    },
    {
      key: "recovered",
      label: "Total money recovered",
      currency: true,
      Icon: CheckCircle2,
      cardClass:
        "border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-teal-50/60 dark:border-emerald-800/50 dark:from-emerald-950/50 dark:to-teal-950/30",
      accentBar: "bg-emerald-500",
      iconBox:
        "bg-emerald-500/15 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-300",
      labelClass: "text-emerald-800/80 dark:text-emerald-200/80",
      valueClass: "text-emerald-950 dark:text-emerald-50",
    },
    {
      key: "outstanding",
      label: "Outstanding balance",
      currency: true,
      Icon: Wallet,
      cardClass:
        "border-amber-200/80 bg-gradient-to-br from-amber-50 to-orange-50/60 dark:border-amber-800/50 dark:from-amber-950/50 dark:to-orange-950/30",
      accentBar: "bg-amber-500",
      iconBox: "bg-amber-500/15 text-amber-600 dark:bg-amber-400/20 dark:text-amber-300",
      labelClass: "text-amber-800/80 dark:text-amber-200/80",
      valueClass: "text-amber-950 dark:text-amber-50",
    },
    {
      key: "overdue",
      label: "Overdue amount",
      currency: true,
      Icon: AlertTriangle,
      cardClass:
        "border-rose-200/80 bg-gradient-to-br from-rose-50 to-red-50/60 dark:border-rose-800/50 dark:from-rose-950/50 dark:to-red-950/30",
      accentBar: "bg-rose-500",
      iconBox: "bg-rose-500/15 text-rose-600 dark:bg-rose-400/20 dark:text-rose-300",
      labelClass: "text-rose-800/80 dark:text-rose-200/80",
      valueClass: "text-rose-950 dark:text-rose-50",
    },
    {
      key: "dueToday",
      label: "Due today",
      currency: true,
      Icon: CalendarClock,
      cardClass:
        "border-violet-200/80 bg-gradient-to-br from-violet-50 to-purple-50/60 dark:border-violet-800/50 dark:from-violet-950/50 dark:to-purple-950/30",
      accentBar: "bg-violet-500",
      iconBox:
        "bg-violet-500/15 text-violet-600 dark:bg-violet-400/20 dark:text-violet-300",
      labelClass: "text-violet-800/80 dark:text-violet-200/80",
      valueClass: "text-violet-950 dark:text-violet-50",
    },
    {
      key: "upcoming",
      label: "Upcoming payments",
      currency: true,
      Icon: Clock,
      cardClass:
        "border-sky-200/80 bg-gradient-to-br from-sky-50 to-cyan-50/60 dark:border-sky-800/50 dark:from-sky-950/50 dark:to-cyan-950/30",
      accentBar: "bg-sky-500",
      iconBox: "bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300",
      labelClass: "text-sky-800/80 dark:text-sky-200/80",
      valueClass: "text-sky-950 dark:text-sky-50",
    },
    {
      key: "active",
      label: "Active debtors",
      currency: false,
      Icon: Users,
      cardClass:
        "border-indigo-200/80 bg-gradient-to-br from-indigo-50 to-slate-50/70 dark:border-indigo-800/50 dark:from-indigo-950/50 dark:to-slate-900/40",
      accentBar: "bg-indigo-500",
      iconBox:
        "bg-indigo-500/15 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300",
      labelClass: "text-indigo-800/80 dark:text-indigo-200/80",
      valueClass: "text-indigo-950 dark:text-indigo-50",
    },
    {
      key: "settled",
      label: "Settled accounts",
      currency: false,
      Icon: BadgeCheck,
      cardClass:
        "border-teal-200/80 bg-gradient-to-br from-teal-50 to-emerald-50/60 dark:border-teal-800/50 dark:from-teal-950/50 dark:to-emerald-950/30",
      accentBar: "bg-teal-500",
      iconBox: "bg-teal-500/15 text-teal-600 dark:bg-teal-400/20 dark:text-teal-300",
      labelClass: "text-teal-800/80 dark:text-teal-200/80",
      valueClass: "text-teal-950 dark:text-teal-50",
    },
    {
      key: "pending",
      label: "Pending follow-ups",
      currency: false,
      Icon: BellRing,
      cardClass:
        "border-fuchsia-200/80 bg-gradient-to-br from-fuchsia-50 to-pink-50/60 dark:border-fuchsia-800/50 dark:from-fuchsia-950/50 dark:to-pink-950/30",
      accentBar: "bg-fuchsia-500",
      iconBox:
        "bg-fuchsia-500/15 text-fuchsia-600 dark:bg-fuchsia-400/20 dark:text-fuchsia-300",
      labelClass: "text-fuchsia-800/80 dark:text-fuchsia-200/80",
      valueClass: "text-fuchsia-950 dark:text-fuchsia-50",
    },
    {
      key: "recovery",
      label: "Recovery percentage",
      currency: false,
      Icon: TrendingUp,
      cardClass:
        "border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-lime-50/60 dark:border-emerald-800/50 dark:from-emerald-950/50 dark:to-lime-950/30",
      accentBar: "bg-emerald-500",
      iconBox:
        "bg-emerald-500/15 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-300",
      labelClass: "text-emerald-800/80 dark:text-emerald-200/80",
      valueClass: "text-emerald-950 dark:text-emerald-50",
    },
  ] as const;

  function followupRows(items: Followup[]) {
    return items.length ? (
      <ul className="divide-border divide-y">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm"
          >
            <div>
              <p className="font-medium">
                {new Date(item.scheduledAt).toLocaleString("en-IN")}
              </p>
              <p className="text-muted">
                {item.status === "Pending" && Date.parse(item.scheduledAt) < clock
                  ? "Overdue"
                  : item.status}
                {item.promisedDate ? " · Promised " + item.promisedDate : ""}
              </p>
              {item.notes && <p className="break-words">{item.notes}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (item.personId === person && permissions.followup) {
                    setEditFollowup(item);
                    open("followup");
                  } else setPerson(item.personId);
                }}
              >
                {item.personId === person && permissions.followup
                  ? "Update"
                  : "Open person"}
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
                        e instanceof Error ? e.message : "Could not load contact history."
                      );
                    }
                  }}
                >
                  Contact history
                </Button>
              )}
            </div>
            {history?.id === item.id && item.personId === person && (
              <ul className="bg-surface w-full rounded p-2 text-xs">
                {history.rows.map((row) => (
                  <li key={row.updatedAt} className="py-1">
                    {new Date(row.updatedAt).toLocaleString("en-IN")} · {row.status}
                    {row.notes ? " · " + row.notes : ""}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-muted text-sm">No follow-ups.</p>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Udhar Khata</h1>
          <p className="text-muted text-sm">Personal and business receivables</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {permissions.manage && (
            <>
              <Button variant="outline" onClick={() => open("template")}>
                WhatsApp template
              </Button>
              <Button
                onClick={() => {
                  setEditingPerson(false);
                  open("person");
                }}
              >
                Add person
              </Button>
            </>
          )}
        </div>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}
      {!data && !error && (
        <p role="status" className="text-muted">
          Loading ledger…
        </p>
      )}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {metrics.map(
              ({
                key,
                label,
                currency,
                Icon,
                cardClass,
                accentBar,
                iconBox,
                labelClass,
                valueClass,
              }) => {
                const rawVal = data.metrics[key] ?? 0;
                const pct = Math.min(100, Math.max(0, rawVal));
                return (
                  <div
                    key={key}
                    className={`relative min-w-0 overflow-hidden rounded-xl border p-4 shadow-xs transition-transform duration-150 hover:-translate-y-0.5 sm:p-4.5 ${cardClass}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 top-0 h-1 ${accentBar}`}
                    />
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-xs leading-snug font-semibold ${labelClass}`}>
                        {label}
                      </p>
                      <span
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconBox}`}
                        aria-hidden="true"
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                    </div>
                    <p
                      className={`mt-2.5 text-lg font-extrabold tracking-tight break-words tabular-nums sm:text-xl ${valueClass}`}
                    >
                      {currency ? money(rawVal) : rawVal}
                      {key === "recovery" ? "%" : ""}
                    </p>
                    {key === "recovery" && (
                      <div
                        className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-emerald-200/70 dark:bg-emerald-900/60"
                        role="progressbar"
                        aria-label="Recovery percentage"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pct}
                      >
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              }
            )}
          </div>
          {data.followups.some(
            (f) =>
              f.status !== "Completed" &&
              Date.parse(f.scheduledAt) - f.remindMinutes * 60000 <= clock
          ) && (
            <p role="status" className="rounded-lg bg-amber-500/10 p-3 text-sm">
              Follow-up reminders are due. Review the follow-up calendar below.
            </p>
          )}
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className={panel}>
              <h2 className="mb-3 font-bold">People ledger</h2>
              <form
                className="mb-3 flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setAfter("");
                  setQuery(search);
                }}
              >
                <Input
                  label="Name or mobile starts with"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <Button type="submit" size="sm">
                  Search
                </Button>
                <Select
                  label="Account status"
                  value={status}
                  onChange={(e) => {
                    setAfter("");
                    setStatus(e.target.value);
                  }}
                  options={[
                    { value: "all", label: "All" },
                    { value: "outstanding", label: "Outstanding" },
                    { value: "settled", label: "Settled" },
                  ]}
                />
              </form>
              {visible.length ? (
                <ul className="divide-border divide-y">
                  {visible.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-expanded={person === p.id}
                        className="hover:bg-surface flex w-full flex-wrap items-center justify-between gap-2 rounded p-2 text-left"
                        onClick={() => {
                          setPerson(person === p.id ? "" : p.id);
                          setForm(null);
                        }}
                      >
                        <span>
                          <strong className="block">{p.name}</strong>
                          <span className="text-muted text-xs">{p.mobile}</span>
                        </span>
                        <span className="bg-primary/10 rounded-full px-2 py-1 text-xs font-semibold">
                          {p.given > p.recovered
                            ? "Outstanding · " + money(p.given - p.recovered)
                            : p.given
                              ? "Settled"
                              : "No activity"}
                        </span>
                      </button>
                      {person === p.id && (
                        <p className="text-muted px-2 pb-3 text-xs">
                          Given {money(p.given)} · Recovered {money(p.recovered)}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted text-sm">No matching people on this page.</p>
              )}
              <div className="mt-3 flex gap-2">
                {after && (
                  <Button size="sm" variant="outline" onClick={() => setAfter("")}>
                    First page
                  </Button>
                )}
                {data.next && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAfter(data.next!)}
                  >
                    Next page
                  </Button>
                )}
              </div>
            </div>
            <div className={panel}>
              {!details ? (
                <p className="text-muted text-sm">
                  {person ? "Loading person…" : "Select a person to view their account."}
                </p>
              ) : (
                <>
                  <h2 className="text-lg font-bold">{details.person.name}</h2>
                  <p className="text-muted text-sm">
                    {details.person.mobile}
                    {details.person.address ? " · " + details.person.address : ""}
                  </p>
                  {details.person.notes && (
                    <p className="mt-2 text-sm break-words whitespace-pre-wrap">
                      {details.person.notes}
                    </p>
                  )}
                  <p className="my-3 font-semibold">
                    Outstanding {money(details.person.given - details.person.recovered)}
                  </p>
                  <p className="text-muted text-sm">
                    Next due {nextDue || "—"} · Next follow-up{" "}
                    {details.followups
                      .filter((f) => f.status !== "Completed")
                      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0]
                      ?.scheduledAt.slice(0, 10) || "—"}
                  </p>
                  <div className="my-3 flex flex-wrap gap-2">
                    {permissions.post && (
                      <>
                        <Button size="sm" onClick={() => open("give")}>
                          Record money given
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!nextDue}
                          onClick={() => open("recover")}
                        >
                          Receive payment
                        </Button>
                      </>
                    )}
                    {permissions.followup && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditFollowup(undefined);
                          open("followup");
                        }}
                      >
                        Schedule follow-up
                      </Button>
                    )}
                    {permissions.manage && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingPerson(true);
                          open("person");
                        }}
                      >
                        Edit person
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
                          reminderText(details.message, details.person, nextDue || "")
                        )
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open WhatsApp reminder
                    </a>
                  </div>
                  {permissions.export && (
                    <div className="mb-4 flex flex-wrap items-end gap-2">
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
                          className={buttonVariants({ variant: "outline", size: "sm" })}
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
                          {format === "pdf" ? "Printable PDF" : "Excel"}
                        </a>
                      ))}
                    </div>
                  )}
                  <h3 className="mb-1 font-semibold">Individual dues</h3>
                  {details.dues
                    .filter((d) => d.remaining > 0)
                    .map((d) => (
                      <div key={d.id} className="flex justify-between gap-2 py-1 text-sm">
                        <span>{d.dueDate}</span>
                        <span>
                          {money(d.remaining)} of {money(d.amount)}
                        </span>
                      </div>
                    ))}
                  {!nextDue && <p className="text-muted text-sm">No outstanding dues.</p>}
                  <h3 className="mt-4 font-semibold">Transaction history</h3>
                  <ul className="divide-border divide-y">
                    {details.transactions.map((entry) => (
                      <li key={entry.id} className="py-2 text-sm">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium capitalize">
                            {entry.type === "give"
                              ? "Money given"
                              : entry.type === "recover"
                                ? "Payment received"
                                : "Reversal"}{" "}
                            · {entry.date}
                          </span>
                          <span>{money(entry.amount)}</span>
                        </div>
                        <p className="text-muted break-words">
                          {entry.method}
                          {entry.reference ? " · " + entry.reference : ""}
                          {entry.reversedBy ? " · Reversed" : ""}
                        </p>
                        {entry.notes && <p className="break-words">{entry.notes}</p>}
                        <div className="mt-1 flex flex-wrap gap-2">
                          {entry.hasProof && (
                            <a
                              className="text-primary underline"
                              href={
                                api +
                                "?" +
                                new URLSearchParams({ person, proof: entry.id })
                              }
                              target="_blank"
                              rel="noopener"
                            >
                              View payment proof
                            </a>
                          )}
                          {permissions.reverse &&
                            entry.type !== "reverse" &&
                            !entry.reversedBy && (
                              <button
                                type="button"
                                className="text-red-700 underline dark:text-red-300"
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
                                  )
                                    void mutate({
                                      action: "reverse",
                                      personId: person,
                                      requestId: crypto.randomUUID(),
                                      transactionId: entry.id,
                                      notes: reason,
                                    });
                                }}
                              >
                                Reverse
                              </button>
                            )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {!details.transactions.length && (
                    <p className="text-muted text-sm">No transactions yet.</p>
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
                  <h3 className="mt-4 font-semibold">Follow-up history</h3>
                  {followupRows(details.followups)}
                </>
              )}
            </div>
          </div>
          <div className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">Follow-up calendar</h2>
              <Input
                label="Calendar month"
                type="month"
                value={activeMonth}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setCalendarDay("");
                }}
              />
            </div>
            <div
              className="my-4 grid grid-cols-7 gap-1 text-center text-xs"
              aria-label="Calendar days"
            >
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                <span key={day} className="text-muted py-2">
                  {day}
                </span>
              ))}
              {Array.from({ length: monthStart.getUTCDay() }, (_, index) => (
                <span key={"blank-" + index} />
              ))}
              {Array.from({ length: monthLength }, (_, index) => {
                const day = activeMonth + "-" + String(index + 1).padStart(2, "0");
                const pending = data.followups.filter(
                  (f) => dueDay(f.scheduledAt) === day
                ).length;
                return (
                  <button
                    key={day}
                    type="button"
                    aria-label={day + " · " + pending + " follow-ups"}
                    aria-pressed={calendarDay === day}
                    className={`border-border hover:bg-surface min-h-10 rounded border px-1 ${calendarDay === day ? "bg-primary/10 font-bold" : ""}`}
                    onClick={() => setCalendarDay(calendarDay === day ? "" : day)}
                  >
                    {index + 1}
                    {pending > 0 && (
                      <span className="text-primary block font-semibold">{pending}</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <h3 className="font-semibold">Today</h3>
                {followupRows(
                  data.followups.filter((f) => dueDay(f.scheduledAt) === data.today)
                )}
              </div>
              <div>
                <h3 className="font-semibold">Upcoming</h3>
                {followupRows(
                  data.followups.filter((f) => dueDay(f.scheduledAt) > data.today)
                )}
              </div>
              <div>
                <h3 className="font-semibold">{calendarDay || activeMonth}</h3>
                {followupRows(
                  data.followups.filter((f) =>
                    dueDay(f.scheduledAt).startsWith(calendarDay || activeMonth)
                  )
                )}
              </div>
            </div>
          </div>
        </>
      )}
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
            key={form + String(editFollowup?.id)}
            className="space-y-3"
            onSubmit={submit}
          >
            <h2 className="text-lg font-bold">
              {form === "person"
                ? "Person details"
                : form === "give"
                  ? "Record money given"
                  : form === "recover"
                    ? "Receive payment"
                    : form === "followup"
                      ? "Follow-up"
                      : "WhatsApp template"}
            </h2>
            {error && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {error}
              </p>
            )}
            {form === "person" && (
              <>
                {editingPerson && <input type="hidden" name="edit" value="1" />}
                <Input
                  required
                  label="Name"
                  name="name"
                  defaultValue={editingPerson ? details?.person.name : undefined}
                />
                <Input
                  required
                  label="Mobile"
                  name="mobile"
                  type="tel"
                  defaultValue={editingPerson ? details?.person.mobile : undefined}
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
                  <p className="text-muted text-sm">
                    Create an active account in Accounts & Cash/Bank first.
                  </p>
                )}
                <Select
                  required
                  label="Cash or bank account"
                  name="accountId"
                  options={[
                    { value: "", label: "Select an account" },
                    ...(data?.accounts.map((a) => ({ value: a.id, label: a.name })) ??
                      []),
                  ]}
                />
                <Select required label="Method" name="method" options={methods} />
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
                  label="Transaction date"
                  name="date"
                  type="date"
                  defaultValue={data?.today}
                />
                {form === "give" ? (
                  <Input required label="Due date" name="dueDate" type="date" />
                ) : (
                  <Select
                    required
                    label="Allocate to individual due"
                    name="dueId"
                    options={(details?.dues ?? [])
                      .filter((d) => d.remaining > 0)
                      .map((d) => ({
                        value: d.id,
                        label:
                          d.dueDate +
                          " · " +
                          money(d.remaining) +
                          " · " +
                          d.id.slice(0, 8),
                      }))}
                  />
                )}
                <Input label="Reference number" name="reference" />
                <Input label="Notes" name="notes" />
                <Input
                  label="Payment proof (PNG, JPEG, WebP)"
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
                  label="Date and time (your device time zone)"
                  name="scheduledAt"
                  type="datetime-local"
                  defaultValue={
                    editFollowup ? localTime(editFollowup.scheduledAt) : undefined
                  }
                />
                <Input
                  label="Promised payment date"
                  name="promisedDate"
                  type="date"
                  defaultValue={editFollowup?.promisedDate}
                />
                <Input
                  required
                  label="Remind minutes before"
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
                  label="Contact notes"
                  name="notes"
                  defaultValue={editFollowup?.notes}
                />
              </>
            )}
            {form === "template" && (
              <>
                <p className="text-muted text-sm">
                  Available fields: {"{{name}}, {{amount}}, {{due_date}}"}
                </p>
                <textarea
                  required
                  name="message"
                  aria-label="Reminder message"
                  maxLength={500}
                  defaultValue={data?.message}
                  className="min-h-28 w-full rounded border p-2"
                />
              </>
            )}
            <div className="flex justify-end gap-2">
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
