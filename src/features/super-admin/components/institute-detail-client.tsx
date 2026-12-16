"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, KeyRound, ShieldAlert, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  InstituteCascadeDeletionResult,
  InstituteDeletionImpactPreview,
} from "@/services/ghost-data/institute-cascade.service";
import type { InstituteRecord, WalletTransactionRecord } from "@/types/domain";

export function InstituteDetailClient({
  initialInstitute,
  transactions,
}: {
  initialInstitute: InstituteRecord;
  transactions: WalletTransactionRecord[];
}) {
  const router = useRouter();
  const [institute, setInstitute] = React.useState(initialInstitute);
  const [name, setName] = React.useState(initialInstitute.name);
  const [ownerName, setOwnerName] = React.useState(initialInstitute.ownerName);
  const [phone, setPhone] = React.useState(initialInstitute.phone);
  const [address, setAddress] = React.useState(initialInstitute.address);
  const [admissionFeeRupees, setAdmissionFeeRupees] = React.useState(
    String(initialInstitute.pricing.admissionFeePaise / 100)
  );
  const [profileUpdateFeeRupees, setProfileUpdateFeeRupees] = React.useState(
    String(initialInstitute.pricing.profileUpdateFeePaise / 100)
  );
  const [certificateFeeRupees, setCertificateFeeRupees] = React.useState(
    String(initialInstitute.pricing.certificateFeePaise / 100)
  );

  const [loading, setLoading] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [resetPassword, setResetPassword] = React.useState<string | null>(null);
  const [customPasswordInput, setCustomPasswordInput] = React.useState("");
  const [deletePreview, setDeletePreview] =
    React.useState<InstituteDeletionImpactPreview | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = React.useState("");
  const [deletingInstitute, setDeletingInstitute] = React.useState(false);
  const [deleteResult, setDeleteResult] =
    React.useState<InstituteCascadeDeletionResult | null>(null);

  const openDeletePreview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/su/institutes/${institute.id}/delete-preview`);
      const json = (await res.json()) as {
        ok: boolean;
        data?: { preview: InstituteDeletionImpactPreview };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load deletion impact preview.");
        return;
      }
      setDeletePreview(json.data.preview);
      setDeleteConfirmName("");
    } finally {
      setLoading(false);
    }
  };

  const executeCascadeDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePreview) return;
    setDeletingInstitute(true);
    setError(null);
    try {
      const res = await fetch(`/api/su/institutes/${institute.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationName: deleteConfirmName,
          idempotencyKey: `inst_del_${institute.id}_${Date.now()}`,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { result: InstituteCascadeDeletionResult };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Institute deletion failed.");
        return;
      }
      setDeletePreview(null);
      setDeleteResult(json.data.result);
    } finally {
      setDeletingInstitute(false);
    }
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/su/institutes/${institute.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          ownerName,
          phone,
          address,
          admissionFeeRupees: Number(admissionFeeRupees),
          profileUpdateFeeRupees: Number(profileUpdateFeeRupees),
          certificateFeeRupees: Number(certificateFeeRupees),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { institute: InstituteRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to update institute.");
        return;
      }
      setInstitute(json.data.institute);
      setMessage("Institute details updated.");
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const runAction = async (
    action: "activate" | "suspend" | "reset_access",
    customPassword?: string
  ) => {
    setLoading(true);
    setError(null);
    setMessage(null);
    setResetPassword(null);
    try {
      const res = await fetch(`/api/su/institutes/${institute.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ...(customPassword ? { customPassword } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          institute?: InstituteRecord;
          reset?: { instituteCode: string; temporaryPassword: string };
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Action failed.");
        return;
      }
      if (json.data?.institute) {
        setInstitute(json.data.institute);
        setMessage(
          `Institute ${json.data.institute.status === "active" ? "activated" : "suspended"}.`
        );
      }
      if (json.data?.reset) {
        setResetPassword(json.data.reset.temporaryPassword);
        setMessage("Access reset. Share the one-time temporary password securely.");
      }
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3.5 text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="bg-success-soft text-success flex items-start gap-2 rounded-lg border border-emerald-200 p-3.5 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}
      {resetPassword && (
        <div className="bg-warning-soft rounded-xl border border-amber-200 p-4 font-mono text-sm">
          New Temporary Password:{" "}
          <span className="text-foreground font-bold">{resetPassword}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Institute Profile &amp; Pricing</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Institute Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
                <Input
                  label="Owner Name"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
                <Input label="Email (Read-Only)" value={institute.email} disabled />
              </div>
              <Input
                label="Address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Input
                  label="Admission Fee (₹)"
                  type="number"
                  min="0"
                  value={admissionFeeRupees}
                  onChange={(e) => setAdmissionFeeRupees(e.target.value)}
                />
                <Input
                  label="Profile Update (₹)"
                  type="number"
                  min="0"
                  value={profileUpdateFeeRupees}
                  onChange={(e) => setProfileUpdateFeeRupees(e.target.value)}
                />
                <Input
                  label="Certificate Fee (₹)"
                  type="number"
                  min="0"
                  value={certificateFeeRupees}
                  onChange={(e) => setCertificateFeeRupees(e.target.value)}
                />
              </div>
              <Button type="submit" loading={loading}>
                Save Changes
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Access &amp; Wallet</CardTitle>
              <Badge variant={institute.status === "active" ? "success" : "danger"}>
                {institute.status}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="border-border bg-surface rounded-xl border p-4">
              <p className="text-muted text-xs">Current Wallet Balance</p>
              <p className="text-foreground mt-1 text-2xl font-bold">
                ₹{(institute.walletBalancePaise / 100).toFixed(2)}
              </p>
            </div>

            <div className="border-border bg-surface space-y-1.5 rounded-xl border p-3.5 text-xs">
              <p className="text-foreground font-semibold">Institute Login Identifiers</p>
              <div className="text-muted flex justify-between gap-2">
                <span>Institute ID:</span>
                <span className="text-foreground font-semibold">{institute.code}</span>
              </div>
              <div className="text-muted flex justify-between gap-2">
                <span>Login Email:</span>
                <span className="text-foreground font-semibold">{institute.email}</span>
              </div>
              <div className="text-muted flex justify-between gap-2">
                <span>Login Mobile:</span>
                <span className="text-foreground font-semibold">{institute.phone}</span>
              </div>
            </div>

            <div className="border-border space-y-2 rounded-xl border p-3.5">
              <p className="text-foreground text-xs font-semibold">
                Set / Reset Institute Admin Password
              </p>
              <div className="flex gap-2">
                <Input
                  placeholder="Enter new password (min 6 chars)"
                  value={customPasswordInput}
                  onChange={(e) => setCustomPasswordInput(e.target.value)}
                  minLength={6}
                />
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={loading || customPasswordInput.trim().length < 6}
                  onClick={async () => {
                    await runAction("reset_access", customPasswordInput.trim());
                    setCustomPasswordInput("");
                  }}
                >
                  Set Password
                </Button>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                fullWidth
                loading={loading}
                leftIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                onClick={() => runAction("reset_access")}
              >
                Or Generate Random Temp Password
              </Button>
            </div>

            <div className="flex flex-col gap-2.5">
              {institute.status === "active" ? (
                <Button
                  variant="destructive"
                  loading={loading}
                  leftIcon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => runAction("suspend")}
                >
                  Suspend Institute &amp; Revoke Sessions
                </Button>
              ) : (
                <Button
                  variant="primary"
                  loading={loading}
                  onClick={() => runAction("activate")}
                >
                  Activate Institute
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                loading={loading}
                leftIcon={<Trash2 className="h-4 w-4 text-rose-600" aria-hidden="true" />}
                onClick={() => void openDeletePreview()}
                className="border-rose-300 text-rose-700 hover:bg-rose-50"
              >
                Delete Institute Permanently
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Wallet Transaction History</CardTitle>
        </CardHeader>
        <CardContent>
          {transactions.length === 0 ? (
            <p className="text-muted text-sm">No wallet transactions recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-border text-muted border-b text-xs font-semibold uppercase">
                    <th className="py-2.5 pr-4">Date</th>
                    <th className="py-2.5 pr-4">Type</th>
                    <th className="py-2.5 pr-4">Reason</th>
                    <th className="py-2.5 pr-4">Amount</th>
                    <th className="py-2.5">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-border/70 divide-y">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="text-muted py-2.5 pr-4 font-mono text-xs">
                        {tx.createdAt.slice(0, 10)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge variant={tx.type === "credit" ? "success" : "warning"}>
                          {tx.type}
                        </Badge>
                      </td>
                      <td className="text-foreground py-2.5 pr-4">{tx.reason}</td>
                      <td className="py-2.5 pr-4 font-medium">
                        ₹{(tx.amountPaise / 100).toFixed(2)}
                      </td>
                      <td className="py-2.5 font-medium">
                        ₹{(tx.balanceAfterPaise / 100).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {deletePreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={executeCascadeDelete}
            className="border-border bg-card w-full max-w-lg space-y-4 rounded-xl border p-6 shadow-xl"
          >
            <div>
              <h3 className="text-lg font-bold text-rose-700">
                Permanent Institute Cascade Deletion
              </h3>
              <p className="text-muted mt-1 text-xs">
                This will permanently erase <strong>{deletePreview.instituteName}</strong>{" "}
                (<span className="font-mono">{deletePreview.instituteId}</span>) and all
                exclusively owned data. This action cannot be undone.
              </p>
            </div>

            <div className="bg-surface border-border grid grid-cols-2 gap-2 rounded-lg border p-3 text-xs">
              <div>
                Students: <strong>{deletePreview.summary.students}</strong>
              </div>
              <div>
                Staff &amp; Users: <strong>{deletePreview.summary.staffAndUsers}</strong>
              </div>
              <div>
                Courses: <strong>{deletePreview.summary.courses}</strong>
              </div>
              <div>
                Batches: <strong>{deletePreview.summary.batches}</strong>
              </div>
              <div>
                Attendance: <strong>{deletePreview.summary.attendance}</strong>
              </div>
              <div>
                Exams &amp; QBank: <strong>{deletePreview.summary.examinations}</strong>
              </div>
              <div>
                Marksheets: <strong>{deletePreview.summary.marksheets}</strong>
              </div>
              <div>
                Certificates: <strong>{deletePreview.summary.certificates}</strong>
              </div>
              <div>
                Finance &amp; Tx:{" "}
                <strong>{deletePreview.summary.financialAndTransactions}</strong>
              </div>
              <div>
                Other Records: <strong>{deletePreview.summary.otherRecords}</strong>
              </div>
              <div className="col-span-2 border-t pt-1.5 font-semibold">
                Total Firestore Records to Delete: {deletePreview.summary.totalRecords}
              </div>
              <div className="col-span-2 text-emerald-700">
                Shared / Super Admin Auth Accounts Preserved:{" "}
                <strong>{deletePreview.preservedSharedOrSuperAdminUids.length}</strong> |
                Exclusive Auth Accounts to Delete:{" "}
                <strong>{deletePreview.exclusiveAuthUidsToDelete.length}</strong>
              </div>
            </div>

            <div>
              <label className="text-foreground block text-xs font-medium">
                Type{" "}
                <span className="font-mono font-bold text-rose-700">
                  {deletePreview.instituteName}
                </span>{" "}
                to confirm permanent deletion
              </label>
              <Input
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
                placeholder={deletePreview.instituteName}
                required
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={deletingInstitute}
                onClick={() => setDeletePreview(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                loading={deletingInstitute}
                disabled={deleteConfirmName.trim() !== deletePreview.instituteName.trim()}
              >
                Delete Institute Permanently
              </Button>
            </div>
          </form>
        </div>
      )}

      {deleteResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="border-border bg-card w-full max-w-lg space-y-4 rounded-xl border p-6 shadow-xl">
            <h3
              className={`text-lg font-bold ${
                deleteResult.status === "COMPLETED" ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {deleteResult.status === "COMPLETED"
                ? "Institute Permanently Deleted & Verified"
                : "Partial Failure — Remaining Records Detected"}
            </h3>
            <p className="text-muted text-xs">
              Operation ID: <span className="font-mono">{deleteResult.operationId}</span>{" "}
              &bull; Deleted Records: <strong>{deleteResult.totalDeletedRecords}</strong>{" "}
              &bull; Remaining Records:{" "}
              <strong>{deleteResult.totalRemainingRecords}</strong>
            </p>
            <div className="bg-surface border-border grid grid-cols-2 gap-2 rounded-lg border p-3 text-xs">
              <div>
                Authentication Deletion:{" "}
                <strong>{deleteResult.stages.authDeletion}</strong>
              </div>
              <div>
                Firestore Deletion:{" "}
                <strong>{deleteResult.stages.firestoreDeletion}</strong>
              </div>
              <div>
                Storage Deletion: <strong>{deleteResult.stages.storageDeletion}</strong>
              </div>
              <div>
                Final Verification:{" "}
                <strong>{deleteResult.stages.finalVerification}</strong>
              </div>
              <div>
                Auth Deleted: <strong>{deleteResult.deletedAuthUids.length}</strong>
              </div>
              <div>
                Shared Auth Preserved:{" "}
                <strong>{deleteResult.preservedAuthUids.length}</strong>
              </div>
            </div>
            {deleteResult.failedItems.length > 0 && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <p className="font-semibold">Failed Operations:</p>
                <ul className="mt-1 list-disc pl-4">
                  {deleteResult.failedItems.map((f, i) => (
                    <li key={i}>
                      {f.target}: {f.error}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              {deleteResult.status === "PARTIAL_FAILURE" && (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setDeleteResult(null);
                    void openDeletePreview();
                  }}
                >
                  Retry Remaining Cleanup
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  setDeleteResult(null);
                  router.push("/su/institutes");
                  router.refresh();
                }}
              >
                Back to Institutes
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
