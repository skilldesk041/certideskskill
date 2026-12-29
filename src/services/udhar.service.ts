import "server-only";
import { createHash } from "node:crypto";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { instituteAccountsCollection } from "@/lib/firebase/firestore";
import { hasStaffPermission } from "@/lib/security/permissions";
import { AuthError } from "@/lib/security/session";
import { resolveAuthorizedInstitute } from "@/lib/security/tenant";
import { recordAuditLog } from "@/services/audit.service";
import type { SessionUser, StaffPermission } from "@/types/auth";
import {
  cashDelta,
  computeAgingBuckets,
  defaultReminder,
  type Due,
  type Followup,
  type Person,
  type Posting,
  type UdharInput,
} from "@/lib/udhar";

const db = getAdminFirestore;
const root = (id: string) => db().collection("udhar_ledgers").doc(id);
const dateInIndia = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

function statusKeys(person: Pick<Person, "nameKey" | "mobile" | "given" | "recovered">) {
  const status =
    person.given > person.recovered ? "outstanding" : person.given ? "settled" : "new";
  return {
    statusNameKey: status + "|" + person.nameKey,
    statusMobileKey: status + "|" + person.mobile,
  };
}

export async function udharInstitute(
  actor: SessionUser,
  permission: StaffPermission = "udhar:read"
) {
  if (!hasStaffPermission(actor, "udhar:read") || !hasStaffPermission(actor, permission))
    throw new AuthError(403, "FORBIDDEN", "Udhar Khata permission required.");
  return resolveAuthorizedInstitute(actor);
}

export async function readUdhar(actor: SessionUser, query: URLSearchParams) {
  const institute = await udharInstitute(actor);
  const ledger = root(institute.id);
  if (query.get("reminders") === "1") {
    const reminders = await ledger
      .collection("pending_followups")
      .orderBy("scheduledAt")
      .limit(100)
      .get();
    return { followups: reminders.docs.map((doc) => doc.data() as Followup) };
  }
  const personId = query.get("person");
  if (personId) {
    const person = ledger.collection("people").doc(personId);
    let transactionQuery = person.collection("transactions").orderBy("date", "desc");
    const cursor = query.get("transactionAfter");
    if (cursor) {
      const document = await person.collection("transactions").doc(cursor).get();
      if (document.exists) transactionQuery = transactionQuery.startAfter(document);
    }
    const [snap, transactions, dues, followups, settings] = await Promise.all([
      person.get(),
      transactionQuery.limit(51).get(),
      person.collection("dues").get(),
      person.collection("followups").orderBy("scheduledAt", "desc").limit(100).get(),
      ledger.get(),
    ]);
    if (!snap.exists) throw new AuthError(404, "NOT_FOUND", "Person not found.");
    return {
      person: snap.data() as Person,
      transactions: transactions.docs.slice(0, 50).map((d) => d.data() as Posting),
      nextTransaction: transactions.size > 50 ? transactions.docs[49]?.id : null,
      dues: dues.docs.map((d) => d.data() as Due),
      followups: followups.docs.map((d) => d.data() as Followup),
      message: settings.get("message") || defaultReminder,
    };
  }
  const search = (query.get("q") || "").trim().slice(0, 120).toLowerCase();
  const status = query.get("status");
  const filtered = status === "outstanding" || status === "settled";
  const mobile = /^\+?\d+$/.test(search);
  const prefix = filtered ? status + "|" + search : search;
  const field = filtered
    ? mobile
      ? "statusMobileKey"
      : "statusNameKey"
    : mobile
      ? "mobile"
      : "nameKey";
  let listing = ledger.collection("people").orderBy(field);
  if (prefix) listing = listing.startAt(prefix).endAt(prefix + "\uf8ff");
  const after = query.get("after");
  if (after) {
    const cursor = await ledger.collection("people").doc(after).get();
    if (cursor.exists) listing = listing.startAfter(cursor);
  }
  const [people, summary, due, followups, accounts] = await Promise.all([
    listing.limit(31).get(),
    ledger.get(),
    ledger.collection("open_dues").get(),
    ledger.collection("pending_followups").orderBy("scheduledAt").limit(100).get(),
    hasStaffPermission(actor, "udhar:post")
      ? instituteAccountsCollection().where("instituteId", "==", institute.id).get()
      : null,
  ]);
  const today = dateInIndia();
  const dueRows = due.docs.map((d) => d.data() as Due);
  const outstanding = dueRows.reduce((sum, x) => sum + x.remaining, 0);
  const given = Number(summary.get("given") ?? 0),
    recovered = Number(summary.get("recovered") ?? 0);
  return {
    people: people.docs.slice(0, 30).map((d) => d.data() as Person),
    next: people.size > 30 ? people.docs[29]?.id : null,
    openDues: dueRows,
    accounts:
      accounts?.docs
        .map((d) => d.data())
        .filter((a) => a.status === "active")
        .map((a) => ({ id: a.id, name: a.name })) ?? [],
    followups: followups.docs.map((d) => d.data() as Followup),
    message: summary.get("message") || defaultReminder,
    today,
    aging: computeAgingBuckets(dueRows, today),
    metrics: {
      given,
      recovered,
      outstanding,
      overdue: dueRows
        .filter((d) => d.dueDate < today)
        .reduce((s, d) => s + d.remaining, 0),
      dueToday: dueRows
        .filter((d) => d.dueDate === today)
        .reduce((s, d) => s + d.remaining, 0),
      upcoming: dueRows
        .filter((d) => d.dueDate > today)
        .reduce((s, d) => s + d.remaining, 0),
      active: new Set(dueRows.map((d) => d.personId)).size,
      settled: Number(summary.get("settled") ?? 0),
      pending: Number(summary.get("pending") ?? 0),
      recovery: given ? Math.round((recovered / given) * 100) : 0,
    },
  };
}

export async function writeUdhar(actor: SessionUser, input: UdharInput) {
  const permission: StaffPermission =
    input.action === "reverse"
      ? "udhar:reverse"
      : input.action === "followup"
        ? "udhar:followup"
        : input.action === "person" || input.action === "template"
          ? "udhar:manage"
          : "udhar:post";
  const institute = await udharInstitute(actor, permission);
  const ledger = root(institute.id);
  const now = new Date().toISOString();
  const personRef =
    input.action === "template"
      ? null
      : input.personId
        ? ledger.collection("people").doc(input.personId)
        : ledger.collection("people").doc();
  const audit = (tx: FirebaseFirestore.Transaction, targetId: string) =>
    recordAuditLog(
      {
        action: "INSTITUTE_UPDATED",
        actorUid: actor.uid,
        actorRole: actor.role,
        instituteId: institute.id,
        targetId,
        metadata: { udharAction: input.action },
      },
      tx
    );
  return db().runTransaction(async (tx) => {
    if (input.action === "template") {
      tx.set(ledger, { message: input.message }, { merge: true });
      await audit(tx, institute.id);
      return { id: institute.id };
    }
    const person = personRef!;
    const snap = await tx.get(person);
    const existing = snap.data() as Person | undefined;
    if (input.action === "person") {
      if (input.personId && !existing)
        throw new AuthError(404, "NOT_FOUND", "Person not found.");
      const record: Person = {
        id: person.id,
        name: input.name,
        nameKey: input.name.toLowerCase(),
        mobile: input.mobile,
        address: input.address,
        notes: input.notes,
        ...(input.category
          ? { category: input.category }
          : existing?.category
            ? { category: existing.category }
            : {}),
        given: existing?.given ?? 0,
        recovered: existing?.recovered ?? 0,
        updatedAt: now,
      };
      tx.set(person, { ...record, ...statusKeys(record) });
      await audit(tx, person.id);
      return { id: person.id };
    }
    if (!existing) throw new AuthError(404, "NOT_FOUND", "Person not found.");
    const summary = await tx.get(ledger);
    if (input.action === "followup") {
      const ref = input.followupId
        ? person.collection("followups").doc(input.followupId)
        : person.collection("followups").doc();
      const old = (await tx.get(ref)).data() as Followup | undefined;
      if (input.followupId && !old)
        throw new AuthError(404, "NOT_FOUND", "Follow-up not found.");
      const record: Followup = {
        id: ref.id,
        personId: person.id,
        scheduledAt: input.scheduledAt,
        promisedDate: input.promisedDate,
        remindMinutes: input.remindMinutes,
        status: input.status,
        notes: input.notes,
        updatedAt: now,
      };
      const pending = record.status !== "Completed";
      tx.set(ref, record);
      tx.set(ref.collection("history").doc(), { ...record, actorUid: actor.uid });
      const index = ledger.collection("pending_followups").doc(ref.id);
      if (pending) tx.set(index, record);
      else tx.delete(index);
      tx.set(
        ledger,
        {
          pending:
            Number(summary.get("pending") ?? 0) +
            Number(pending) -
            Number(Boolean(old && old.status !== "Completed")),
        },
        { merge: true }
      );
      await audit(tx, ref.id);
      return { id: ref.id };
    }

    const ref = person.collection("transactions").doc(input.requestId);
    const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const stored = (await tx.get(ref)).data() as Posting | undefined;
    if (stored) {
      if (stored.fingerprint !== fingerprint)
        throw new AuthError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Request ID was already used for different data."
        );
      return { id: ref.id };
    }
    const originalRef =
      input.action === "reverse"
        ? person.collection("transactions").doc(input.transactionId)
        : null;
    const original = originalRef
      ? ((await tx.get(originalRef)).data() as Posting | undefined)
      : undefined;
    if (
      input.action === "reverse" &&
      (!original || original.type === "reverse" || original.reversedBy)
    )
      throw new AuthError(409, "INVALID_REVERSAL", "This entry cannot be reversed.");
    const dueId =
      input.action === "give"
        ? ref.id
        : input.action === "recover"
          ? input.dueId
          : original!.dueId;
    const dueRef = person.collection("dues").doc(dueId);
    const due = (await tx.get(dueRef)).data() as Due | undefined;
    const accountId = input.action === "reverse" ? original!.accountId : input.accountId;
    const accountRef = instituteAccountsCollection().doc(accountId);
    const account = (await tx.get(accountRef)).data();
    const referenceKey =
      input.action !== "reverse" && input.reference.trim()
        ? ledger.collection("payment_references").doc(
            createHash("sha256")
              .update(accountId + "|" + input.reference.toLowerCase())
              .digest("hex")
          )
        : null;
    if (referenceKey && (await tx.get(referenceKey)).exists) {
      throw new AuthError(
        409,
        "DUPLICATE_REFERENCE",
        "This account already has a transaction with that reference."
      );
    }
    if (
      !account ||
      account.instituteId !== institute.id ||
      (input.action !== "reverse" && account.status !== "active")
    )
      throw new AuthError(
        404,
        "ACCOUNT_NOT_FOUND",
        "Select an active institute cash or bank account."
      );
    const amount = input.action === "reverse" ? original!.amount : input.amountPaise;
    const movement =
      input.action === "reverse" ? -original!.cashDelta : cashDelta(input.action, amount);
    if (!Number.isSafeInteger(account.ledgerBalancePaise + movement))
      throw new AuthError(
        409,
        "BALANCE_LIMIT",
        "Account balance exceeds supported limits."
      );
    if (
      input.action === "give" &&
      (input.dueDate < input.date || input.date > dateInIndia())
    )
      throw new AuthError(
        400,
        "INVALID_DATE",
        "Due date must follow the transaction date, and transactions cannot be future dated."
      );
    if (input.action === "recover" && input.date > dateInIndia())
      throw new AuthError(400, "INVALID_DATE", "Payments cannot be future dated.");
    if (input.action !== "give" && !due)
      throw new AuthError(404, "DUE_NOT_FOUND", "Individual due not found.");
    if (original?.type === "give" && due!.remaining !== due!.amount)
      throw new AuthError(409, "ALLOCATED_DUE", "Reverse allocated recoveries first.");
    const remaining = (due?.remaining ?? 0) - movement;
    if (remaining < 0)
      throw new AuthError(
        409,
        "OVERPAYMENT",
        "Payment exceeds the outstanding amount on this due."
      );
    const dueRecord: Due = {
      id: dueId,
      personId: person.id,
      amount: original?.type === "give" ? 0 : (due?.amount ?? amount),
      dueDate: input.action === "give" ? input.dueDate : due!.dueDate,
      remaining,
    };
    const givenDelta =
      input.action === "give" ? amount : original?.type === "give" ? -amount : 0;
    const recoveredDelta =
      input.action === "recover" ? amount : original?.type === "recover" ? -amount : 0;
    const given = existing.given + givenDelta,
      recovered = existing.recovered + recoveredDelta;
    const settled = (a: number, b: number) => Number(a > 0 && a === b);
    const entry: Posting = {
      id: ref.id,
      personId: person.id,
      dueId,
      accountId,
      type: input.action,
      amount,
      cashDelta: movement,
      receivableDelta: -movement,
      date: input.action === "reverse" ? dateInIndia() : input.date,
      method: input.action === "reverse" ? original!.method : input.method,
      reference: input.action === "reverse" ? "" : input.reference,
      notes: input.notes,
      createdAt: now,
      fingerprint,
      ...(original ? { reverses: original.id } : {}),
      hasProof: input.action !== "reverse" && Boolean(input.proof),
    };
    tx.set(ref, entry);
    if (input.action !== "reverse" && input.proof) {
      tx.set(ref.collection("attachments").doc("proof"), { data: input.proof });
    }
    if (referenceKey)
      tx.create(referenceKey, {
        personId: person.id,
        transactionId: entry.id,
        createdAt: now,
      });
    if (originalRef) tx.update(originalRef, { reversedBy: entry.id });
    tx.set(dueRef, dueRecord);
    const openRef = ledger.collection("open_dues").doc(person.id + "_" + dueId);
    if (remaining) tx.set(openRef, dueRecord);
    else tx.delete(openRef);
    tx.update(person, {
      given,
      recovered,
      updatedAt: now,
      ...statusKeys({ ...existing, given, recovered }),
    });
    tx.update(accountRef, {
      ledgerBalancePaise: account.ledgerBalancePaise + movement,
      hasUdharPostings: true,
      updatedAt: now,
    });
    tx.set(
      ledger,
      {
        given: Number(summary.get("given") ?? 0) + givenDelta,
        recovered: Number(summary.get("recovered") ?? 0) + recoveredDelta,
        settled:
          Number(summary.get("settled") ?? 0) +
          settled(given, recovered) -
          settled(existing.given, existing.recovered),
      },
      { merge: true }
    );
    await audit(tx, entry.id);
    return { id: entry.id };
  });
}

export function udharPersonRef(instituteId: string, personId: string) {
  return root(instituteId).collection("people").doc(personId);
}
