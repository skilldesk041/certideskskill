"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Copy,
  Expand,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import type {
  ActiveCertificateTemplate,
  CertificateTemplateRecord,
} from "@/types/templates";
import type { CertificateTemplateAction } from "@/services/template-studio.service";

export type TemplateGalleryCard = Pick<
  CertificateTemplateRecord,
  "id" | "name" | "version" | "status" | "widthMm" | "heightMm"
> & {
  preview: string;
};

const PX_PER_MM = 96 / 25.4;

function PreviewFrame({
  template,
  zoom = 1,
  lazy = false,
}: {
  template: TemplateGalleryCard;
  zoom?: number;
  lazy?: boolean;
}) {
  const container = React.useRef<HTMLDivElement>(null);
  const [available, setAvailable] = React.useState(0);
  const width = template.widthMm * PX_PER_MM;
  const height = template.heightMm * PX_PER_MM;
  const scale =
    (lazy
      ? Math.min(available / width, (available * 210) / 297 / height)
      : available / width) * zoom;
  React.useEffect(() => {
    const element = container.current;
    if (!element) return;
    const resize = new ResizeObserver(([entry]) =>
      setAvailable(entry?.contentRect.width ?? 0)
    );
    resize.observe(element);
    return () => resize.disconnect();
  }, []);
  return (
    <div
      ref={container}
      className={lazy ? "grid w-full place-items-center" : "w-full"}
      style={{ aspectRatio: lazy ? "297 / 210" : undefined }}
    >
      <div
        className="relative mx-auto bg-white shadow-md"
        style={{
          width: width * scale,
          height: height * scale,
          maxWidth: lazy ? "100%" : undefined,
        }}
      >
        {scale > 0 && (
          <iframe
            title={`${template.name} v${template.version} demonstration`}
            srcDoc={template.preview}
            sandbox=""
            loading={lazy ? "lazy" : "eager"}
            tabIndex={-1}
            className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
            style={{ width, height, transform: `scale(${scale})` }}
          />
        )}
      </div>
    </div>
  );
}

export function CertificateTemplateGallery({
  templates,
  active,
  activeVersion,
  documentType = "certificate",
}: {
  templates: TemplateGalleryCard[];
  active: ActiveCertificateTemplate;
  activeVersion?: TemplateGalleryCard | undefined;
  documentType?: "certificate" | "marksheet";
}) {
  const router = useRouter();
  const dialog = React.useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = React.useState<TemplateGalleryCard>();
  const [zoom, setZoom] = React.useState(1);
  const [working, setWorking] = React.useState<string>();
  const [refreshing, startTransition] = React.useTransition();
  const [feedback, setFeedback] = React.useState<{
    kind: "ok" | "error";
    message: string;
  }>();
  const blocked = Boolean(working || refreshing);
  const sorted = [...templates].sort(
    (a, b) =>
      Number(b.id === active.templateId) - Number(a.id === active.templateId) ||
      a.name.localeCompare(b.name)
  );

  React.useEffect(() => {
    if (preview && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [preview]);

  function openPreview(template: TemplateGalleryCard) {
    setZoom(1);
    setPreview(template);
  }

  async function apply(template: TemplateGalleryCard, action: CertificateTemplateAction) {
    if (blocked) return;
    if (
      (action === "archive" || action === "delete") &&
      !window.confirm(
        action === "delete"
          ? `Remove “${template.name}” from the gallery? Issued certificates keep their saved versions.`
          : `Archive “${template.name}”?`
      )
    )
      return;
    setFeedback(undefined);
    setWorking(template.id);
    try {
      const response = await fetch(`/api/su/templates/${documentType}s`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: template.id, version: template.version, action }),
      });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.error?.message ?? "Unable to update the template.");
      setFeedback({
        kind: "ok",
        message: {
          activate: `“${template.name}” v${template.version} is now active for new ${documentType}s.`,
          duplicate: "Draft copy created.",
          publish:
            documentType === "certificate"
              ? "Published and active for all certificate downloads."
              : "Template published.",
          archive: "Template archived.",
          delete: "Template removed from the gallery.",
        }[action],
      });
      startTransition(() => router.refresh());
    } catch (error) {
      setFeedback({
        kind: "error",
        message:
          error instanceof Error ? error.message : "Unable to update the template.",
      });
    } finally {
      setWorking(undefined);
    }
  }

  return (
    <section className="space-y-5" aria-label={`${documentType} templates`}>
      <div className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="bg-primary-soft text-primary rounded-xl p-2.5">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-muted text-xs">
              {documentType === "certificate"
                ? "Active for all certificate downloads"
                : "Active for new marksheets"}
            </p>
            <p className="text-foreground text-sm font-semibold">
              {activeVersion?.name ?? "Active template"} · v{active.version}
            </p>
          </div>
        </div>
        {documentType === "marksheet" && (
          <Button
            size="sm"
            disabled={blocked}
            onClick={async () => {
              setWorking("create");
              setFeedback(undefined);
              try {
                const response = await fetch("/api/su/templates/marksheets", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "create" }),
                });
                const result = await response.json();
                if (!response.ok)
                  throw new Error(
                    result.error?.message || "Could not create a marksheet."
                  );
                router.push(
                  `/su/marksheet-templates/${encodeURIComponent(result.data.template.id)}/editor`
                );
              } catch (error) {
                setFeedback({
                  kind: "error",
                  message:
                    error instanceof Error
                      ? error.message
                      : "Could not create a marksheet.",
                });
              } finally {
                setWorking(undefined);
              }
            }}
          >
            Create New Template
          </Button>
        )}
        {activeVersion && (
          <Button size="sm" variant="outline" onClick={() => openPreview(activeVersion)}>
            Preview live version
          </Button>
        )}
      </div>
      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error"
              ? "bg-danger-soft text-danger rounded-lg p-3 text-sm"
              : "bg-success-soft text-success rounded-lg p-3 text-sm"
          }
        >
          {feedback.message}
        </div>
      )}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-3">
        {sorted.map((template) => {
          const isActive = template.id === active.templateId;
          const isLiveVersion = isActive && template.version === active.version;
          return (
            <article
              key={template.id}
              aria-busy={working === template.id}
              className="border-border bg-card group relative overflow-hidden rounded-2xl border shadow-sm"
            >
              <div className="bg-surface relative grid place-items-center overflow-hidden p-4">
                <PreviewFrame template={template} lazy />
                <button
                  type="button"
                  onClick={() => openPreview(template)}
                  aria-label={`Full preview of ${template.name}`}
                  className="focus-visible:outline-primary absolute inset-0 cursor-zoom-in rounded-t-2xl focus-visible:outline-2 focus-visible:outline-offset-[-3px]"
                />
                <span className="bg-card border-border pointer-events-none absolute right-5 bottom-5 flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium shadow-sm">
                  <Expand className="size-3" aria-hidden="true" /> Full Preview
                </span>
              </div>
              <div className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-foreground font-semibold break-words">
                      {template.name}
                    </h3>
                    <p className="text-muted text-xs">
                      {template.widthMm} × {template.heightMm} mm
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge
                      variant={template.status === "published" ? "success" : "outline"}
                    >
                      {template.status} · v{template.version}
                    </Badge>
                    {isActive && (
                      <Badge variant="success">
                        {isLiveVersion ? "Active" : `Active v${active.version}`}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="border-border flex flex-wrap gap-2 border-t pt-3">
                  <Link
                    prefetch={false}
                    className={buttonVariants({ size: "sm", variant: "outline" })}
                    href={`/su/${documentType}-templates/${encodeURIComponent(template.id)}/editor`}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" /> Edit in Studio
                  </Link>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={blocked}
                    onClick={() => void apply(template, "duplicate")}
                  >
                    <Copy className="size-3.5" aria-hidden="true" /> Duplicate
                  </Button>
                  {template.status !== "published" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={blocked}
                      onClick={() => void apply(template, "publish")}
                    >
                      Publish
                    </Button>
                  )}
                  {template.status === "published" && !isLiveVersion && (
                    <Button
                      size="sm"
                      disabled={blocked}
                      onClick={() => void apply(template, "activate")}
                    >
                      Activate
                    </Button>
                  )}
                  {!isActive && template.status !== "archived" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={blocked}
                      onClick={() => void apply(template, "archive")}
                    >
                      <Archive className="size-3.5" aria-hidden="true" /> Archive
                    </Button>
                  )}
                  {!isActive && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger"
                      disabled={blocked}
                      onClick={() => void apply(template, "delete")}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" /> Delete
                    </Button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <dialog
        ref={dialog}
        onClose={() => setPreview(undefined)}
        className="bg-background text-foreground fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden backdrop:bg-black/60"
        aria-labelledby="certificate-gallery-preview-title"
      >
        {preview && (
          <div className="flex h-full flex-col">
            <header className="border-border flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6">
              <div>
                <h2 id="certificate-gallery-preview-title" className="font-semibold">
                  {preview.name} · v{preview.version}
                </h2>
                <p className="text-muted text-xs">Demonstration data</p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Zoom out"
                  disabled={zoom <= 0.5}
                  onClick={() => setZoom((value) => Math.max(0.5, value - 0.25))}
                >
                  <ZoomOut className="size-4" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Fit certificate"
                  onClick={() => setZoom(1)}
                >
                  {zoom === 1 ? "Fit" : `${zoom * 100}%`}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Zoom in"
                  disabled={zoom >= 2.5}
                  onClick={() => setZoom((value) => Math.min(2.5, value + 0.25))}
                >
                  <ZoomIn className="size-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Close preview"
                  onClick={() => dialog.current?.close()}
                >
                  <X className="size-5" />
                </Button>
              </div>
            </header>
            <div className="bg-surface [container-type:size] min-h-0 flex-1 overflow-auto p-4 sm:p-8">
              <div
                className="mx-auto"
                style={{
                  width: `min(100%, 1150px, calc(100cqh * ${preview.widthMm / preview.heightMm}))`,
                }}
              >
                <PreviewFrame template={preview} zoom={zoom} />
              </div>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
