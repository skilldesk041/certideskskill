import "server-only";
import type { CollectionReference } from "firebase-admin/firestore";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { AuthError } from "@/lib/security/session";
import { generateId } from "@/lib/utils/ids";
import type { SessionUser } from "@/types/auth";

export type WebsiteInquiryStatus = "new" | "reviewed" | "replied";

export interface WebsiteInquiryRecord {
  id: string;
  name: string;
  email: string;
  message: string;
  source: "homepage_paper_plane";
  status: WebsiteInquiryStatus;
  reviewedByUid?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

function websiteInquiriesCol() {
  return getAdminFirestore().collection(
    "website_inquiries"
  ) as CollectionReference<WebsiteInquiryRecord>;
}

export async function createWebsiteInquiry(input: {
  name: string;
  email: string;
  message: string;
}): Promise<WebsiteInquiryRecord> {
  const id = generateId("WINQ");
  const now = new Date().toISOString();
  const record: WebsiteInquiryRecord = {
    id,
    name: input.name.trim() || "Visitor",
    email: input.email.trim().toLowerCase(),
    message: input.message.trim(),
    source: "homepage_paper_plane",
    status: "new",
    createdAt: now,
    updatedAt: now,
  };
  await websiteInquiriesCol().doc(id).set(record);
  return record;
}

export async function listWebsiteInquiries(
  actor: SessionUser
): Promise<WebsiteInquiryRecord[]> {
  if (actor.role !== "super_admin") {
    throw new AuthError(403, "FORBIDDEN", "Super Admin access required.");
  }
  const snap = await websiteInquiriesCol().get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200);
}

export async function updateWebsiteInquiryStatus(
  actor: SessionUser,
  input: { id: string; status: WebsiteInquiryStatus }
): Promise<WebsiteInquiryRecord> {
  if (actor.role !== "super_admin") {
    throw new AuthError(403, "FORBIDDEN", "Super Admin access required.");
  }
  const ref = websiteInquiriesCol().doc(input.id);
  const snap = await ref.get();
  const existing = snap.data();
  if (!snap.exists || !existing) {
    throw new AuthError(404, "NOT_FOUND", "Website inquiry not found.");
  }
  const updated: WebsiteInquiryRecord = {
    ...existing,
    status: input.status,
    reviewedByUid: actor.uid,
    updatedAt: new Date().toISOString(),
  };
  await ref.set(updated);
  return updated;
}
