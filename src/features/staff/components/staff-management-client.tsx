"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Pencil, Search, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { StaffPermission } from "@/types/auth";
import type { UserProfileRecord } from "@/types/domain";

const AVAILABLE_PERMISSIONS: { value: StaffPermission; label: string }[] = [
  { value: "students:read", label: "View Students" },
  { value: "students:write", label: "Admit & Edit Students" },
  { value: "courses:read", label: "View Courses" },
  { value: "courses:write", label: "Manage Courses" },
  { value: "batches:read", label: "View Batches" },
  { value: "batches:write", label: "Manage Batches" },
  { value: "attendance:read", label: "View Attendance" },
  { value: "attendance:write", label: "Mark & Edit Attendance" },
  { value: "fees:read", label: "View Fee Ledger" },
  { value: "fees:write", label: "Collect Student Fees" },
  { value: "udhar:read", label: "Udhar Khata: read" },
  { value: "udhar:manage", label: "Udhar Khata: manage" },
  { value: "udhar:post", label: "Udhar Khata: post" },
  { value: "udhar:reverse", label: "Udhar Khata: reverse" },
  { value: "udhar:followup", label: "Udhar Khata: followup" },
  { value: "udhar:export", label: "Udhar Khata: export" },
  { value: "exams:read", label: "View Exams & Marksheets" },
  { value: "exams:write", label: "Manage Exams & Marks" },
  { value: "certificates:read", label: "View Certificates" },
  { value: "certificates:issue", label: "Issue & Revoke Certificates" },
  { value: "wallet:read", label: "View Platform Wallet" },
  { value: "reports:read", label: "View Reports & Exports" },
  { value: "communication:send", label: "Send Notifications" },
];

export function StaffManagementClient({
  initialStaff,
  canCreate,
}: {
  initialStaff: UserProfileRecord[];
  canCreate: boolean;
}) {
  const router = useRouter();
  const [staffList, setStaffList] = React.useState(initialStaff);
  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [permissions, setPermissions] = React.useState<StaffPermission[]>([
    "students:read",
    "attendance:read",
    "attendance:write",
  ]);
  const [loading, setLoading] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "active" | "suspended">(
    "all"
  );
  const [editingStaff, setEditingStaff] = React.useState<UserProfileRecord | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editEmail, setEditEmail] = React.useState("");
  const [editPermissions, setEditPermissions] = React.useState<StaffPermission[]>([]);
  const [deleteTarget, setDeleteTarget] = React.useState<UserProfileRecord | null>(null);

  const filteredStaff = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return staffList.filter((m) => {
      if (statusFilter === "active" && m.disabled) return false;
      if (statusFilter === "suspended" && !m.disabled) return false;
      if (!q) return true;
      return m.displayName.toLowerCase().includes(q) || m.email.toLowerCase().includes(q);
    });
  }, [staffList, search, statusFilter]);

  function openEditModal(member: UserProfileRecord) {
    setEditingStaff(member);
    setEditName(member.displayName);
    setEditEmail(member.email);
    setEditPermissions(member.permissions);
    setError(null);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStaff) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/institute/staff/${editingStaff.uid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: editName,
          email: editEmail,
          permissions: editPermissions,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { staff: UserProfileRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to update staff member.");
        return;
      }
      setStaffList((prev) =>
        prev.map((s) => (s.uid === editingStaff.uid ? json.data!.staff : s))
      );
      setEditingStaff(null);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/institute/staff/${deleteTarget.uid}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { staff: UserProfileRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to archive staff member.");
        return;
      }
      setStaffList((prev) =>
        prev.map((s) => (s.uid === deleteTarget.uid ? json.data!.staff : s))
      );
      setDeleteTarget(null);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }
  const [error, setError] = React.useState<string | null>(null);
  const [createdPassword, setCreatedPassword] = React.useState<string | null>(null);

  const togglePermission = (perm: StaffPermission) => {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleCreate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setCreatedPassword(null);
    try {
      const res = await fetch("/api/institute/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName, email, permissions }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { staff: UserProfileRecord; temporaryPassword: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to create staff member.");
        return;
      }
      setStaffList((prev) => [json.data!.staff, ...prev]);
      setCreatedPassword(json.data.temporaryPassword);
      setDisplayName("");
      setEmail("");
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStatus = async (uid: string, nextDisabled: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/institute/staff/${uid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disabled: nextDisabled }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { staff: UserProfileRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to update staff status.");
        return;
      }
      setStaffList((prev) => prev.map((m) => (m.uid === uid ? json.data!.staff : m)));
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>Staff &amp; Teachers Directory</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-48 flex-1">
              <Search
                className="text-muted pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search staff by name or email..."
                className="border-border bg-surface text-foreground placeholder:text-muted focus:border-primary w-full rounded-lg border py-2 pr-3 pl-8 text-xs focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "active" | "suspended")
              }
              aria-label="Filter staff by status"
              className="border-border bg-surface text-foreground rounded-lg border px-3 py-2 text-xs focus:outline-none"
            >
              <option value="all">All ({staffList.length})</option>
              <option value="active">
                Active ({staffList.filter((s) => !s.disabled).length})
              </option>
              <option value="suspended">
                Suspended ({staffList.filter((s) => s.disabled).length})
              </option>
            </select>
          </div>

          {filteredStaff.length === 0 ? (
            <p className="text-muted text-sm">No matching staff accounts found.</p>
          ) : (
            <div className="space-y-3">
              {filteredStaff.map((member) => (
                <div
                  key={member.uid}
                  className="border-border space-y-2.5 rounded-xl border p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-foreground font-medium">{member.displayName}</p>
                      <p className="text-muted text-xs">{member.email}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={member.disabled ? "danger" : "success"}>
                        {member.disabled ? "Suspended" : "Active"}
                      </Badge>
                      {canCreate && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditModal(member)}
                          >
                            <Pencil className="mr-1 h-3 w-3" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            loading={loading}
                            onClick={() =>
                              handleToggleStatus(member.uid, !member.disabled)
                            }
                          >
                            {member.disabled ? "Activate" : "Suspend"}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setDeleteTarget(member)}
                            className="text-danger hover:bg-danger/10"
                          >
                            <Trash2 className="mr-1 h-3 w-3" aria-hidden="true" />
                            Delete
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {member.permissions.map((perm) => (
                      <Badge key={perm} variant="outline">
                        {perm}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {canCreate && (
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Add Staff / Teacher</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div
                role="alert"
                className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            {createdPassword && (
              <div className="bg-success-soft text-success flex items-start gap-2 rounded-lg border border-emerald-200 p-3 text-xs">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  Staff account created. Temporary password:{" "}
                  <span className="text-foreground font-mono font-bold">
                    {createdPassword}
                  </span>
                </div>
              </div>
            )}
            <form onSubmit={handleCreate} className="space-y-4">
              <Input
                label="Staff / Teacher Name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
              <Input
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <div className="space-y-1.5">
                <p className="text-foreground text-sm font-medium">Module Permissions</p>
                <div className="border-border grid max-h-60 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border p-3">
                  {AVAILABLE_PERMISSIONS.map((perm) => (
                    <Checkbox
                      key={perm.value}
                      label={perm.label}
                      checked={permissions.includes(perm.value)}
                      onChange={() => togglePermission(perm.value)}
                    />
                  ))}
                </div>
              </div>
              <Button type="submit" fullWidth loading={loading}>
                Create Staff Account
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {editingStaff && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setEditingStaff(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="border-border bg-card w-full max-w-lg rounded-xl border p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-foreground mb-3 text-base font-bold">
              Edit Staff — {editingStaff.displayName}
            </h3>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <Input
                label="Staff / Teacher Name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
              <Input
                label="Email"
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                required
              />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-foreground text-sm font-medium">
                    Module Permissions
                  </p>
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setEditPermissions(AVAILABLE_PERMISSIONS.map((p) => p.value))
                      }
                      className="text-primary hover:underline"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditPermissions([])}
                      className="text-muted hover:underline"
                    >
                      Deselect All
                    </button>
                  </div>
                </div>
                <div className="border-border grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
                  {AVAILABLE_PERMISSIONS.map((perm) => (
                    <Checkbox
                      key={perm.value}
                      label={perm.label}
                      checked={editPermissions.includes(perm.value)}
                      onChange={() =>
                        setEditPermissions((prev) =>
                          prev.includes(perm.value)
                            ? prev.filter((p) => p !== perm.value)
                            : [...prev, perm.value]
                        )
                      }
                    />
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingStaff(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={loading}>
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setDeleteTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="border-border bg-card w-full max-w-md space-y-4 rounded-xl border p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-foreground text-base font-bold">
              Suspend / Archive Staff Account?
            </h3>
            <p className="text-muted text-xs">
              Are you sure you want to suspend/archive{" "}
              <strong className="text-foreground">{deleteTarget.displayName}</strong> (
              {deleteTarget.email})? Historical attendance, certificates, marksheets, and
              audit logs will be preserved.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="bg-danger text-white hover:opacity-90"
                loading={loading}
                onClick={() => void handleConfirmDelete()}
              >
                Confirm Archive
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
