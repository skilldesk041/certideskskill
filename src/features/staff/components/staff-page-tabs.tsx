"use client";

import * as React from "react";
import { Banknote, ShieldCheck } from "lucide-react";
import { StaffManagementClient } from "@/features/staff/components/staff-management-client";
import { StaffPayrollPanel } from "@/features/staff/components/staff-payroll-panel";
import type { UserProfileRecord } from "@/types/domain";

export function StaffPageTabs({
  initialStaff,
  canCreate,
}: {
  initialStaff: UserProfileRecord[];
  canCreate: boolean;
}) {
  const [tab, setTab] = React.useState<"directory" | "payroll">("directory");

  return (
    <div className="space-y-5">
      <div className="border-border bg-background inline-flex rounded-xl border p-1 shadow-xs">
        <button
          type="button"
          onClick={() => setTab("directory")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === "directory"
              ? "bg-primary text-white shadow-xs"
              : "text-muted hover:text-foreground"
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Staff &amp; Permissions
        </button>
        <button
          type="button"
          onClick={() => setTab("payroll")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === "payroll"
              ? "bg-primary text-white shadow-xs"
              : "text-muted hover:text-foreground"
          }`}
        >
          <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
          Salary &amp; Payroll
        </button>
      </div>

      {tab === "directory" ? (
        <StaffManagementClient initialStaff={initialStaff} canCreate={canCreate} />
      ) : (
        <StaffPayrollPanel initialStaff={initialStaff} canManage={canCreate} />
      )}
    </div>
  );
}
