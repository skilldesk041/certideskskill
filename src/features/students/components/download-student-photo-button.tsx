"use client";

import * as React from "react";
import { Download } from "lucide-react";

function getExtensionFromSrc(src: string): string {
  const dataMatch = src.match(/^data:image\/([a-zA-Z0-9+]+);base64,/);
  if (dataMatch?.[1]) {
    return dataMatch[1] === "jpeg" ? "jpg" : dataMatch[1].toLowerCase();
  }
  const urlMatch = src.match(/\.(png|jpe?g|webp)(?:\?|$)/i);
  if (urlMatch?.[1]) {
    return urlMatch[1].toLowerCase() === "jpeg" ? "jpg" : urlMatch[1].toLowerCase();
  }
  return "jpg";
}

export function DownloadStudentPhotoButton({
  src,
  studentCode,
  fullName,
}: {
  src: string;
  studentCode: string;
  fullName: string;
}) {
  const [downloading, setDownloading] = React.useState(false);

  const safeName =
    `${studentCode || fullName || "student"}-photo`.replace(/[^a-zA-Z0-9_-]+/g, "-") +
    `.${getExtensionFromSrc(src)}`;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      if (src.startsWith("data:") || src.startsWith("/")) {
        const a = document.createElement("a");
        a.href = src;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
      const res = await fetch(src);
      if (!res.ok) throw new Error("fetch_failed");
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(src, "_blank", "noopener,noreferrer");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleDownload()}
      disabled={downloading}
      className="border-border bg-background text-foreground hover:bg-surface mt-1.5 inline-flex w-full items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition disabled:opacity-60 print:hidden"
      title={`Download ${fullName}'s photo`}
    >
      <Download className="h-3 w-3" aria-hidden="true" />
      {downloading ? "Saving…" : "Download"}
    </button>
  );
}
