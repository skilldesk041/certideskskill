"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PSD_MAX_PAGES } from "@/lib/pdf/certificate-press-options";

type Capabilities = { svg: boolean; eps: boolean; cmyk: boolean; psd: boolean };

export function CertificatePrintExport({
  ids,
  onClose,
  documentType = "certificate",
}: {
  ids: string[];
  onClose: () => void;
  documentType?: "certificate" | "marksheet";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [format, setFormat] = useState("corel");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [downloaded, setDownloaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const endpoint = `/api/institute/${documentType}s/${encodeURIComponent(ids[0]!)}/pdf`;
  const batchLimit =
    format === "psd" ? PSD_MAX_PAGES : documentType === "marksheet" ? 30 : 50;

  useEffect(() => {
    const controller = new AbortController();
    dialog.current?.showModal();
    fetch(`${endpoint}?press=capabilities`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Print options could not be loaded.");
        return response.json() as Promise<Capabilities>;
      })
      .then(setCapabilities)
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [endpoint]);

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setWarnings([]);
    setDownloaded(false);
    const query = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget))
      query.set(key, String(value));
    query.set("press", "1");
    if (ids.length > 1) query.set("bulkIds", ids.join(","));
    try {
      const response = await fetch(`${endpoint}?${query}`);
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(
          failure?.error?.message || "The certificate export failed. Try again."
        );
      }
      const warningHeader = response.headers.get("X-Print-Warnings");
      if (warningHeader)
        setWarnings(JSON.parse(decodeURIComponent(warningHeader)) as string[]);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download =
        response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ||
        "Certificates.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setDownloaded(true);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "The certificate export failed."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onCancel={(event) => {
        if (loading) event.preventDefault();
      }}
      aria-labelledby="certificate-press-title"
      className="bg-surface text-foreground fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border p-6 shadow-xl backdrop:bg-slate-950/60"
    >
      <form onSubmit={download} className="space-y-4">
        <div>
          <h2 id="certificate-press-title" className="text-xl font-semibold">
            Professional print export
          </h2>
          <p className="text-muted text-sm">
            {ids.length} {documentType}
            {ids.length === 1 ? "" : "s"} · A4 · 300 DPI minimum for raster images
          </p>
        </div>
        <fieldset
          disabled={!capabilities || loading}
          className="space-y-4 disabled:opacity-60"
        >
          <Select
            name="format"
            label="Export format"
            value={format}
            onChange={(event) => setFormat(event.target.value)}
            options={[
              { value: "corel", label: "CorelDRAW-compatible vector PDF" },
              { value: "pdf", label: "Print-ready PDF" },
              ...(capabilities?.svg ? [{ value: "svg", label: "SVG" }] : []),
              ...(capabilities?.eps ? [{ value: "eps", label: "EPS" }] : []),
              ...(capabilities?.psd
                ? [{ value: "psd", label: "Photoshop PSD · 300 DPI" }]
                : []),
            ]}
          />
          <p className="text-muted text-xs">
            {format === "corel"
              ? "Import the vector PDF in licensed CorelDRAW and use Save As to create the CDR file."
              : format === "psd"
                ? "Flattened RGB artwork at 300 DPI. Multipage and bulk exports download one PSD per page in a ZIP."
                : format === "svg" || format === "eps"
                  ? "Conversion may outline fonts. Bulk exports download as a ZIP."
                  : "Bulk exports download as one multipage PDF."}
            {capabilities &&
              (!capabilities.svg || !capabilities.eps) &&
              " The server needs a converter to offer SVG and EPS."}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Input
              name="bleedMm"
              label="Bleed (mm)"
              type="number"
              min="0"
              max="6"
              step="0.5"
              defaultValue="0"
              required
            />
            <Input
              name="safeMarginMm"
              label="Safe margin (mm)"
              type="number"
              min="0"
              max="15"
              step="0.5"
              defaultValue="5"
              required
            />
          </div>
          <Select
            key={format}
            name="colorProfile"
            label="Colour profile"
            options={[
              { value: "source-rgb", label: "Source RGB" },
              ...(capabilities?.cmyk && (format === "corel" || format === "pdf")
                ? [{ value: "cmyk", label: "Printer CMYK (server ICC profile)" }]
                : []),
            ]}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="cropMarks" value="1" /> Add crop marks
          </label>
        </fieldset>
        {!capabilities && !error && (
          <p role="status" className="text-muted text-sm">
            Loading print options…
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        {downloaded && (
          <p role="status" className="text-sm">
            Download started.
          </p>
        )}
        {warnings.length > 0 && (
          <ul
            aria-label="Print warnings"
            className="list-disc space-y-1 rounded-lg bg-amber-50 p-3 pl-7 text-xs text-amber-950"
          >
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => dialog.current?.close()}
            disabled={loading}
          >
            Close
          </Button>
          <Button
            type="submit"
            loading={loading}
            disabled={!capabilities || ids.length > batchLimit}
          >
            Export
          </Button>
        </div>
        {ids.length > batchLimit && (
          <p role="alert" className="text-sm">
            Select up to {batchLimit} {documentType}s per export.
          </p>
        )}
      </form>
    </dialog>
  );
}
