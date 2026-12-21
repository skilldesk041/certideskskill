"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, FileText, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { StudentDocumentRecord } from "@/services/student-lifecycle.service";

export function StudentDocumentsPanel({
  studentId,
  initialDocuments,
  canEdit,
}: {
  studentId: string;
  initialDocuments: StudentDocumentRecord[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [docs, setDocs] = React.useState(initialDocuments);
  const [title, setTitle] = React.useState("");
  const [category, setCategory] =
    React.useState<StudentDocumentRecord["category"]>("id_proof");
  const [url, setUrl] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/institute/students/${encodeURIComponent(studentId)}/lifecycle`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "add_document",
            title,
            category,
            url,
            notes: notes || undefined,
          }),
        }
      );
      const json = (await res.json()) as {
        data?: { document?: StudentDocumentRecord };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not add document.");
        return;
      }
      if (json.data?.document) {
        setDocs((prev) => [json.data!.document!, ...prev]);
      }
      setTitle("");
      setUrl("");
      setNotes("");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(documentId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/institute/students/${encodeURIComponent(studentId)}/lifecycle`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "delete_document", documentId }),
        }
      );
      if (res.ok) {
        setDocs((prev) => prev.filter((d) => d.id !== documentId));
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      id="student-documents"
      className="border-border bg-card rounded-2xl border p-4 shadow-sm sm:p-5"
    >
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold sm:text-base">
        <FileText className="text-primary size-5" aria-hidden />
        Student Documents
      </h3>

      {canEdit && (
        <form onSubmit={handleAdd} className="border-border mb-4 space-y-3 border-b pb-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Document title"
              placeholder="e.g. Aadhaar Card Front"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <label className="block text-sm font-medium">
              Category
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as StudentDocumentRecord["category"])
                }
                className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm"
              >
                <option value="id_proof">ID Proof</option>
                <option value="photo">Photo</option>
                <option value="marksheet">Marksheet</option>
                <option value="certificate">Certificate</option>
                <option value="receipt">Receipt</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>
          <Input
            type="url"
            label="Document URL (https://)"
            placeholder="https://..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
          />
          <Input
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          {error && <p className="text-danger text-xs">{error}</p>}
          <Button type="submit" size="sm" loading={busy}>
            <Plus className="size-3.5" aria-hidden /> Add document
          </Button>
        </form>
      )}

      {docs.length === 0 ? (
        <p className="text-muted text-xs">No student documents attached yet.</p>
      ) : (
        <ul className="divide-border divide-y text-xs">
          {docs.map((doc) => (
            <li
              key={doc.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-foreground flex items-center gap-2 font-semibold">
                  <span className="truncate">{doc.title}</span>
                  <Badge variant="outline">{doc.category.replace(/_/g, " ")}</Badge>
                </p>
                {doc.notes && <p className="text-muted mt-0.5">{doc.notes}</p>}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary inline-flex items-center gap-1 font-semibold hover:underline"
                >
                  Open <ExternalLink className="size-3" />
                </a>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`Delete ${doc.title}`}
                    disabled={busy}
                    onClick={() => handleDelete(doc.id)}
                    className="text-danger hover:bg-danger/10 cursor-pointer rounded-md p-1"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
