"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  buildMarksheetDocument,
  DEMO_MARKSHEET,
  MARKSHEET_DESIGNS,
  marksheetVariables,
} from "@/lib/pdf/marksheet-document";
import type {
  CertificateTemplateElement,
  MarksheetTemplateRecord,
} from "@/types/templates";

export function MarksheetStudioClient({
  initialTemplate,
}: {
  initialTemplate: MarksheetTemplateRecord;
}) {
  const router = useRouter();
  const [template, setTemplate] = useState(initialTemplate);
  const [selectedId, setSelected] = useState("");
  const [past, setPast] = useState<MarksheetTemplateRecord[]>([]);
  const [future, setFuture] = useState<MarksheetTemplateRecord[]>([]);
  const [zoom, setZoom] = useState(0.7);
  const [snap, setSnap] = useState(true);
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [qr, setQr] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const drag = useRef<{
    before: MarksheetTemplateRecord;
    element: CertificateTemplateElement;
    x: number;
    y: number;
    resize: boolean;
  } | null>(null);
  const fields = marksheetVariables(DEMO_MARKSHEET);
  const elements = template.elements ?? [];
  const selected = elements.find((element) => element.id === selectedId);
  const width = template.orientation === "landscape" ? 297 : 210;
  const height = template.orientation === "landscape" ? 210 : 297;
  const px = 96 / 25.4;
  const html = buildMarksheetDocument(template, DEMO_MARKSHEET, qr);

  useEffect(() => {
    void QRCode.toDataURL("https://example.test/verify/marksheet/DEMO", { width: 512 })
      .then(setQr)
      .catch(() => undefined);
  }, []);

  function change(patch: Partial<MarksheetTemplateRecord>) {
    setPast((items) => [...items.slice(-29), template]);
    setFuture([]);
    setTemplate({ ...template, ...patch });
  }

  function updateLayer(patch: Partial<CertificateTemplateElement>) {
    change({
      elements: elements.map((entry) =>
        entry.id === selectedId ? { ...entry, ...patch } : entry
      ),
    });
  }

  function addLayer(type: CertificateTemplateElement["type"], content: string) {
    const id = crypto.randomUUID();
    change({
      elements: [
        ...elements,
        {
          id,
          label:
            type === "image"
              ? "Uploaded image"
              : type === "banner"
                ? "Shape"
                : "Custom text",
          type,
          content,
          xMm: 5,
          yMm: 5,
          widthMm: 45,
          heightMm: 8,
          fontFamily: "Helvetica",
          fontSizePt: 10,
          fontWeight: "normal",
          align: "left",
          colorHex: "#15233b",
          ...(type === "banner" ? { backgroundColorHex: "#dce8f4" } : {}),
          zIndex: elements.length + 1,
        },
      ],
    });
    setSelected(id);
  }

  function move(event: React.PointerEvent) {
    const state = drag.current;
    if (!state) return;
    const scaled = (value: number) => (snap ? Math.round(value / 2) * 2 : value);
    const dx = (event.clientX - state.x) / (px * zoom);
    const dy = (event.clientY - state.y) / (px * zoom);
    const element = state.element;
    const patch = state.resize
      ? {
          widthMm: Math.max(
            4,
            Math.min(width - element.xMm, scaled(element.widthMm + dx))
          ),
          heightMm: Math.max(
            4,
            Math.min(height - element.yMm, scaled(element.heightMm + dy))
          ),
        }
      : {
          xMm: Math.max(0, Math.min(width - element.widthMm, scaled(element.xMm + dx))),
          yMm: Math.max(0, Math.min(height - element.heightMm, scaled(element.yMm + dy))),
        };
    setTemplate((current) => ({
      ...current,
      elements: current.elements?.map((entry) =>
        entry.id === element.id ? { ...entry, ...patch } : entry
      ),
    }));
  }

  async function save(next: "published" | "draft") {
    setSaving(true);
    setStatus("");
    try {
      const response = await fetch("/api/su/templates/marksheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...template, status: next }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error?.message || "Could not save the template.");
      setTemplate(result.data.template);
      setPast([]);
      setFuture([]);
      setStatus(
        next === "published"
          ? "Published. Activate this version from the gallery."
          : "Draft saved."
      );
      router.refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save the template.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{template.name}</h1>
          <p className="text-muted text-sm">
            {template.status} · v{template.version} · Demo data
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!past.length}
            onClick={() => {
              setFuture([template, ...future]);
              setTemplate(past.at(-1)!);
              setPast(past.slice(0, -1));
            }}
          >
            Undo
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!future.length}
            onClick={() => {
              setPast([...past, template]);
              setTemplate(future[0]!);
              setFuture(future.slice(1));
            }}
          >
            Redo
          </Button>
          <Button size="sm" variant="outline" onClick={() => setPreview(!preview)}>
            {preview ? "Edit layers" : "Preview"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const windowRef = window.open("", "_blank");
              if (!windowRef)
                return setStatus("Allow pop-ups to open the print preview.");
              windowRef.opener = null;
              windowRef.document.write(html);
              windowRef.document.close();
            }}
          >
            Open print preview
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => void save("draft")}
          >
            Save Draft
          </Button>
          <Button size="sm" loading={saving} onClick={() => void save("published")}>
            Publish
          </Button>
        </div>
      </header>
      {status && (
        <p role="status" className="rounded border p-2 text-sm">
          {status}
        </p>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <section className="bg-surface overflow-hidden rounded-xl border">
          <div className="flex flex-wrap items-center gap-3 border-b p-3 text-sm">
            <label>
              Zoom{" "}
              <input
                type="range"
                min=".3"
                max="1.5"
                step=".05"
                value={zoom}
                onChange={(event) => setZoom(Number(event.target.value))}
              />{" "}
              {Math.round(zoom * 100)}%
            </label>
            <label>
              <input
                type="checkbox"
                checked={snap}
                onChange={(event) => setSnap(event.target.checked)}
              />{" "}
              Snap to 2 mm grid
            </label>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPreview(false);
                addLayer("text", "{{student_name}}");
              }}
            >
              Add Text
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPreview(false);
                addLayer("banner", "");
              }}
            >
              Add Shape
            </Button>
            <Button size="sm" variant="outline" onClick={() => upload.current?.click()}>
              Upload Image
            </Button>
            <input
              ref={upload}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                if (file.size > 350000)
                  return setStatus("Choose a PNG, JPEG, or WebP under 350 KB.");
                const reader = new FileReader();
                reader.onload = () => {
                  setPreview(false);
                  addLayer("image", String(reader.result));
                };
                reader.readAsDataURL(file);
              }}
            />
          </div>
          <div className="max-h-[76vh] overflow-auto p-4">
            <div
              className="relative mx-auto bg-white shadow"
              style={{ width: width * px * zoom, height: height * px * zoom }}
              onPointerMove={move}
              onLostPointerCapture={() => {
                if (!drag.current) return;
                const previous = drag.current.before;
                drag.current = null;
                setPast((items) => [...items.slice(-29), previous]);
                setFuture([]);
              }}
            >
              <iframe
                ref={frame}
                title="Marksheet document preview"
                sandbox=""
                srcDoc={html}
                className="absolute origin-top-left border-0"
                style={{
                  width: width * px,
                  height: height * px,
                  transform: "scale(" + zoom + ")",
                }}
              />
              {!preview &&
                elements
                  .filter((element) => element.visible !== false)
                  .map((element) => (
                    <div
                      key={element.id}
                      className={
                        "absolute cursor-move touch-none " +
                        (element.id === selectedId
                          ? "border-2 border-blue-600"
                          : "border border-dashed border-blue-400")
                      }
                      style={{
                        left: (9 + element.xMm) * px * zoom,
                        top: (9 + element.yMm) * px * zoom,
                        width: element.widthMm * px * zoom,
                        height: element.heightMm * px * zoom,
                      }}
                      onPointerDown={(event) => {
                        setSelected(element.id);
                        if (element.locked) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        drag.current = {
                          before: template,
                          element,
                          x: event.clientX,
                          y: event.clientY,
                          resize: (event.target as HTMLElement).dataset.resize === "true",
                        };
                      }}
                    >
                      {element.id === selectedId && !element.locked && (
                        <span
                          data-resize="true"
                          className="absolute right-0 bottom-0 size-3 cursor-nwse-resize bg-blue-600"
                        />
                      )}
                    </div>
                  ))}
            </div>
          </div>
        </section>
        <aside className="space-y-4 rounded-xl border p-4">
          <Input
            label="Template name"
            value={template.name}
            onChange={(event) => change({ name: event.target.value })}
          />
          <Input
            label="Document heading"
            value={template.headerTitle}
            onChange={(event) => change({ headerTitle: event.target.value })}
          />
          <Select
            label="Design"
            value={
              template.design ??
              MARKSHEET_DESIGNS.find(([, , id]) => id === template.id)?.[0] ??
              "standard"
            }
            options={MARKSHEET_DESIGNS.map(([value, label]) => ({ value, label }))}
            onChange={(event) => change({ design: event.target.value })}
          />
          <Select
            label="Orientation"
            value={template.orientation}
            options={[
              { value: "portrait", label: "A4 portrait" },
              { value: "landscape", label: "A4 landscape" },
            ]}
            onChange={(event) =>
              change({
                orientation: event.target.value as MarksheetTemplateRecord["orientation"],
              })
            }
          />
          <Select
            label="Document font"
            value={template.font ?? "sans"}
            options={[
              { value: "sans", label: "Arial" },
              { value: "serif", label: "Georgia" },
            ]}
            onChange={(event) => change({ font: event.target.value })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              label="Accent"
              type="color"
              value={template.accent ?? "#12335a"}
              onChange={(event) => change({ accent: event.target.value })}
            />
            <Input
              label="Paper"
              type="color"
              value={template.paper ?? "#ffffff"}
              onChange={(event) => change({ paper: event.target.value })}
            />
          </div>
          <Input
            label="Row spacing (mm)"
            type="number"
            min={1}
            max={5}
            step={0.25}
            value={template.rowSpacing ?? 2}
            onChange={(event) => change({ rowSpacing: Number(event.target.value) })}
          />
          <details>
            <summary className="cursor-pointer font-medium">Table columns</summary>
            <div className="space-y-2 py-2">
              {template.columns.map((column, index) => (
                <div key={index} className="grid grid-cols-[1fr_5rem_6rem] gap-1">
                  <Input
                    aria-label={"Column " + (index + 1) + " title"}
                    value={column.label}
                    onChange={(event) =>
                      change({
                        columns: template.columns.map((entry, i) =>
                          i === index ? { ...entry, label: event.target.value } : entry
                        ),
                      })
                    }
                  />
                  <Input
                    aria-label="Column width"
                    type="number"
                    min={5}
                    max={80}
                    value={column.widthPercent}
                    onChange={(event) =>
                      change({
                        columns: template.columns.map((entry, i) =>
                          i === index
                            ? { ...entry, widthPercent: Number(event.target.value) }
                            : entry
                        ),
                      })
                    }
                  />
                  <Select
                    aria-label="Column alignment"
                    value={column.align}
                    options={["left", "center", "right"].map((value) => ({
                      value,
                      label: value,
                    }))}
                    onChange={(event) =>
                      change({
                        columns: template.columns.map((entry, i) =>
                          i === index
                            ? {
                                ...entry,
                                align: event.target.value as typeof column.align,
                              }
                            : entry
                        ),
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </details>
          <Input
            label="Footer"
            value={template.footerNote}
            onChange={(event) => change({ footerNote: event.target.value })}
          />
          <Select
            label="Layers"
            value={selectedId}
            options={[
              { value: "", label: "Select a layer" },
              ...elements.map((element) => ({ value: element.id, label: element.label })),
            ]}
            onChange={(event) => setSelected(event.target.value)}
          />
          {selected && (
            <div className="space-y-2">
              <Input
                label="Layer name"
                value={selected.label}
                onChange={(event) => updateLayer({ label: event.target.value })}
              />
              {selected.type === "text" && (
                <>
                  <Input
                    label="Layer text"
                    value={selected.content}
                    onChange={(event) => updateLayer({ content: event.target.value })}
                  />
                  <Select
                    label="Insert variable"
                    value=""
                    options={[
                      { value: "", label: "Choose a field" },
                      ...Object.keys(fields).map((value) => ({
                        value,
                        label: value.replaceAll("_", " "),
                      })),
                    ]}
                    onChange={(event) => {
                      if (event.target.value)
                        updateLayer({
                          content: selected.content + " {{" + event.target.value + "}}",
                        });
                    }}
                  />
                </>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Input
                  label="Font size"
                  type="number"
                  min={5}
                  max={96}
                  value={selected.fontSizePt}
                  onChange={(event) =>
                    updateLayer({ fontSizePt: Number(event.target.value) })
                  }
                />
                <Input
                  label="Layer colour"
                  type="color"
                  value={
                    selected.type === "banner"
                      ? selected.backgroundColorHex
                      : selected.colorHex
                  }
                  onChange={(event) =>
                    updateLayer(
                      selected.type === "banner"
                        ? { backgroundColorHex: event.target.value }
                        : { colorHex: event.target.value }
                    )
                  }
                />
              </div>
              <Select
                label="Weight"
                value={selected.fontWeight}
                options={[
                  { value: "normal", label: "Regular" },
                  { value: "bold", label: "Bold" },
                ]}
                onChange={(event) =>
                  updateLayer({
                    fontWeight: event.target.value === "bold" ? "bold" : "normal",
                  })
                }
              />
              <Select
                label="Alignment"
                value={selected.align}
                options={["left", "center", "right"].map((value) => ({
                  value,
                  label: value,
                }))}
                onChange={(event) =>
                  updateLayer({ align: event.target.value as typeof selected.align })
                }
              />
              <div className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => updateLayer({ locked: !selected.locked })}
                >
                  {selected.locked ? "Unlock" : "Lock"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => updateLayer({ visible: selected.visible === false })}
                >
                  {selected.visible === false ? "Show" : "Hide"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    updateLayer({
                      zIndex: Math.max(...elements.map((entry) => entry.zIndex ?? 0)) + 1,
                    })
                  }
                >
                  Bring forward
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    change({
                      elements: elements.filter((entry) => entry.id !== selectedId),
                    });
                    setSelected("");
                  }}
                >
                  Remove
                </Button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
