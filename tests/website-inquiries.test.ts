import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, Map<string, Record<string, unknown>>>();

function getCol(name: string) {
  let col = store.get(name);
  if (!col) {
    col = new Map();
    store.set(name, col);
  }
  return col;
}

function makeDocRef(colName: string, id: string) {
  return {
    id,
    get: async () => {
      const data = getCol(colName).get(id);
      return {
        exists: Boolean(data),
        data: () => (data ? structuredClone(data) : undefined),
      };
    },
    set: async (data: Record<string, unknown>) => {
      getCol(colName).set(id, structuredClone(data));
    },
  };
}

vi.mock("server-only", () => ({}));

vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: () => ({
    collection: (name: string) => ({
      doc: (id: string) => makeDocRef(name, id),
      get: async () => ({
        docs: Array.from(getCol(name).entries()).map(([id, data]) => ({
          id,
          data: () => structuredClone(data),
        })),
      }),
    }),
  }),
}));

import { suNavGroups, suRouteTitles } from "@/config/su-nav";
import {
  createWebsiteInquiry,
  listWebsiteInquiries,
  updateWebsiteInquiryStatus,
} from "@/services/website-inquiry.service";
import type { SessionUser } from "@/types/auth";

const superAdmin: SessionUser = {
  uid: "su_test_1",
  email: "su@certidesk.test",
  role: "super_admin",
  instituteId: null,
  studentId: null,
  permissions: [],
  mustChangePassword: false,
};

const instituteAdmin: SessionUser = {
  uid: "inst_admin_1",
  email: "owner@inst.test",
  role: "institute_admin",
  instituteId: "INST_1",
  studentId: null,
  permissions: [],
  mustChangePassword: false,
};

const studentUser: SessionUser = {
  uid: "stu_1",
  email: "student@inst.test",
  role: "student",
  instituteId: "INST_1",
  studentId: "STU_1",
  permissions: [],
  mustChangePassword: false,
};

describe("Website Inquiries route and Super Admin shell integration", () => {
  it("lives inside the (portal) route group so it inherits SuShell", () => {
    const portalPage = resolve(
      process.cwd(),
      "src/app/su/(portal)/website-inquiries/page.tsx"
    );
    const portalLoading = resolve(
      process.cwd(),
      "src/app/su/(portal)/website-inquiries/loading.tsx"
    );
    const oldPage = resolve(process.cwd(), "src/app/su/website-inquiries/page.tsx");

    expect(existsSync(portalPage)).toBe(true);
    expect(existsSync(portalLoading)).toBe(true);
    expect(existsSync(oldPage)).toBe(false);
  });

  it("is registered in suNavGroups and suRouteTitles", () => {
    const allItems = suNavGroups.flatMap((group) => group.items);
    const navItem = allItems.find((item) => item.href === "/su/website-inquiries");

    expect(navItem).toBeDefined();
    expect(navItem?.label).toBe("Website Inquiries");
    expect(suRouteTitles["/su/website-inquiries"]).toBe("Website Inquiries");
  });
});

describe("Website inquiry service access control and status updates", () => {
  beforeEach(() => {
    store.clear();
  });

  it("blocks non-super-admin roles from listing or updating inquiries", async () => {
    const created = await createWebsiteInquiry({
      name: "Test Visitor",
      email: "visitor@example.com",
      message: "Hello from test",
    });

    await expect(listWebsiteInquiries(instituteAdmin)).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
    await expect(listWebsiteInquiries(studentUser)).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
    await expect(
      updateWebsiteInquiryStatus(instituteAdmin, {
        id: created.id,
        status: "reviewed",
      })
    ).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
  });

  it("lists inquiries newest first and preserves all fields across status transitions", async () => {
    const first = await createWebsiteInquiry({
      name: "Asha Verma",
      email: "asha@example.com",
      message: "Interested in plans for 300 students.",
    });
    getCol("website_inquiries").set(first.id, {
      ...first,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    });

    const second = await createWebsiteInquiry({
      name: "Rohan Mehta",
      email: "rohan@example.com",
      message: "Need a demo for our academy.",
    });
    getCol("website_inquiries").set(second.id, {
      ...second,
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-02T10:00:00.000Z",
    });

    const list = await listWebsiteInquiries(superAdmin);
    expect(list.map((i) => i.id)).toEqual([second.id, first.id]);

    const reviewed = await updateWebsiteInquiryStatus(superAdmin, {
      id: first.id,
      status: "reviewed",
    });
    expect(reviewed.status).toBe("reviewed");
    expect(reviewed.reviewedByUid).toBe(superAdmin.uid);
    expect(reviewed.name).toBe("Asha Verma");
    expect(reviewed.email).toBe("asha@example.com");
    expect(reviewed.message).toBe("Interested in plans for 300 students.");
    expect(reviewed.source).toBe("homepage_paper_plane");
    expect(reviewed.createdAt).toBe("2026-12-01T10:00:00.000Z");

    const replied = await updateWebsiteInquiryStatus(superAdmin, {
      id: first.id,
      status: "replied",
    });
    expect(replied.status).toBe("replied");
    expect(replied.reviewedByUid).toBe(superAdmin.uid);
    expect(replied.message).toBe("Interested in plans for 300 students.");
  });

  it("returns 404 when updating a missing inquiry", async () => {
    await expect(
      updateWebsiteInquiryStatus(superAdmin, {
        id: "WINQ_MISSING",
        status: "reviewed",
      })
    ).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
  });
});
