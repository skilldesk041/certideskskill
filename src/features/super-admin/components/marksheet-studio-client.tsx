"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Copy,
  Eye,
  EyeOff,
  Grid,
  Layers,
  Lock,
  Plus,
  Printer,
  Redo2,
  Save,
  Shuffle,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type {
  CertificateTemplateElement,
  MarksheetTemplateRecord,
} from "@/types/templates";

const DEFAULT_ELEMENTS: CertificateTemplateElement[] = [
  {
    id: "mks_hdr",
    type: "text",
    label: "Header Title",
    content: "{{institute_name}}\nSTATEMENT OF MARKS & ACADEMIC TRANSCRIPT",
    xMm: 15,
    yMm: 14,
    widthMm: 180,
    heightMm: 22,
    fontFamily: "Helvetica",
    fontSizePt: 16,
    fontWeight: "bold",
    colorHex: "#0F172A",
    align: "center",
    zIndex: 2,
  },
  {
    id: "mks_stu",
    type: "placeholder",
    label: "Student Details",
    content:
      "Student: {{student_name}}   |   Roll/ID: {{student_id}}\nCourse: {{course_name}}   |   Session: {{academic_session}}",
    xMm: 15,
    yMm: 42,
    widthMm: 140,
    heightMm: 22,
    fontFamily: "Helvetica",
    fontSizePt: 10,
    fontWeight: "normal",
    colorHex: "#1E293B",
    align: "left",
    zIndex: 2,
  },
  {
    id: "mks_photo",
    type: "image",
    label: "Student Photo",
    content: "{{student_photo}}",
    xMm: 165,
    yMm: 40,
    widthMm: 28,
    heightMm: 32,
    fontFamily: "Helvetica",
    fontSizePt: 9,
    fontWeight: "normal",
    colorHex: "#64748B",
    borderColorHex: "#CBD5E1",
    align: "center",
    zIndex: 2,
  },
  {
    id: "mks_tbl",
    type: "marks_table",
    label: "Subject Marks Table",
    content: "{{subjects_table}}",
    xMm: 15,
    yMm: 78,
    widthMm: 180,
    heightMm: 110,
    fontFamily: "Helvetica",
    fontSizePt: 9,
    fontWeight: "normal",
    colorHex: "#0F172A",
    backgroundColorHex: "#F8FAFC",
    borderColorHex: "#CBD5E1",
    align: "left",
    zIndex: 2,
  },
  {
    id: "mks_res",
    type: "placeholder",
    label: "Result Summary",
    content:
      "Total: {{obtained_marks}} / {{maximum_marks}}   |   Percentage: {{total_percentage}}%   |   Grade: {{grade}}   |   Result: {{result}}",
    xMm: 15,
    yMm: 196,
    widthMm: 180,
    heightMm: 14,
    fontFamily: "Helvetica",
    fontSizePt: 10,
    fontWeight: "bold",
    colorHex: "#0F172A",
    backgroundColorHex: "#EFF6FF",
    borderColorHex: "#BFDBFE",
    align: "center",
    zIndex: 2,
  },
  {
    id: "mks_qr",
    type: "qr_code",
    label: "Verification QR",
    content: "{{qr_code}}",
    xMm: 18,
    yMm: 245,
    widthMm: 24,
    heightMm: 24,
    fontFamily: "Helvetica",
    fontSizePt: 8,
    fontWeight: "normal",
    colorHex: "#0F172A",
    align: "center",
    zIndex: 2,
  },
  {
    id: "mks_sig",
    type: "text",
    label: "Authorized Signatory",
    content: "Authorized Signatory\n{{institute_name}}",
    xMm: 135,
    yMm: 252,
    widthMm: 58,
    heightMm: 18,
    fontFamily: "Helvetica",
    fontSizePt: 9,
    fontWeight: "bold",
    colorHex: "#0F172A",
    align: "center",
    zIndex: 2,
  },
];

const VARIABLES = [
  "{{institute_name}}",
  "{{student_name}}",
  "{{father_name}}",
  "{{student_id}}",
  "{{course_name}}",
  "{{academic_session}}",
  "{{subjects_table}}",
  "{{maximum_marks}}",
  "{{obtained_marks}}",
  "{{total_percentage}}",
  "{{grade}}",
  "{{result}}",
  "{{issue_date}}",
  "{{verification_id}}",
  "{{qr_code}}",
];

const MARKSHEET_PRESETS: Array<{
  key: string;
  label: string;
  borderColor: string;
  bgColor: string;
  elements: CertificateTemplateElement[];
}> = [
  {
    key: "standard_academic",
    label: "1. Standard Academic A4",
    borderColor: "#CBD5E1",
    bgColor: "#FFFFFF",
    elements: DEFAULT_ELEMENTS,
  },
  {
    key: "classic_red_border",
    label: "2. Classic Red Border Academic",
    borderColor: "#991B1B",
    bgColor: "#FFFFFF",
    elements: DEFAULT_ELEMENTS.map((el) =>
      el.id === "mks_hdr"
        ? { ...el, colorHex: "#991B1B", content: "{{institute_name}}\nMARKSHEET" }
        : el.id === "mks_res"
          ? { ...el, backgroundColorHex: "#FEF2F2", borderColorHex: "#991B1B" }
          : el
    ),
  },
  {
    key: "premium_navy_gold",
    label: "3. Premium Navy & Gold",
    borderColor: "#D4AF37",
    bgColor: "#FFFDF7",
    elements: DEFAULT_ELEMENTS.map((el) =>
      el.id === "mks_hdr"
        ? { ...el, colorHex: "#0F2942" }
        : el.id === "mks_res"
          ? { ...el, backgroundColorHex: "#FEF9C3", borderColorHex: "#D4AF37" }
          : el
    ),
  },
  {
    key: "modern_minimal",
    label: "4. Modern Minimal Academic",
    borderColor: "#E2E8F0",
    bgColor: "#FFFFFF",
    elements: DEFAULT_ELEMENTS.map((el) =>
      el.id === "mks_hdr" ? { ...el, colorHex: "#1D4ED8" } : el
    ),
  },
  {
    key: "corporate_academic",
    label: "5. Professional Corporate Academic",
    borderColor: "#1E3A8A",
    bgColor: "#F8FAFC",
    elements: DEFAULT_ELEMENTS.map((el) =>
      el.id === "mks_hdr"
        ? { ...el, colorHex: "#FFFFFF", backgroundColorHex: "#1E3A8A" }
        : el
    ),
  },
];

export function MarksheetStudioClient({
  initialTemplate,
}: {
  initialTemplate: MarksheetTemplateRecord;
}) {
  const router = useRouter();
  const [template, setTemplate] =
    React.useState<MarksheetTemplateRecord>(initialTemplate);
  const [elements, setElements] = React.useState<CertificateTemplateElement[]>(
    (
      initialTemplate as MarksheetTemplateRecord & {
        elements?: CertificateTemplateElement[];
      }
    ).elements?.length
      ? (
          initialTemplate as MarksheetTemplateRecord & {
            elements: CertificateTemplateElement[];
          }
        ).elements
      : DEFAULT_ELEMENTS
  );
  const [history, setHistory] = React.useState<CertificateTemplateElement[][]>([]);
  const [future, setFuture] = React.useState<CertificateTemplateElement[][]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(
    elements[0]?.id ?? null
  );
  const [leftTab, setLeftTab] = React.useState<"elements" | "layers" | "variables">(
    "elements"
  );
  const [zoom, setZoom] = React.useState(0.85);
  const [showGrid, setShowGrid] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [previewStudent, setPreviewStudent] = React.useState<{
    fullName: string;
    studentCode: string;
    courseName: string;
  } | null>(null);
  const [presetKey, setPresetKey] = React.useState("standard_academic");
  const [canvasBorderColor, setCanvasBorderColor] = React.useState("#CBD5E1");
  const [canvasBgColor, setCanvasBgColor] = React.useState("#FFFFFF");
  const [dragState, setDragState] = React.useState<{
    id: string;
    startX: number;
    startY: number;
    origXMm: number;
    origYMm: number;
  } | null>(null);

  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const pxPerMm = 3.2 * zoom;

  const commitElements = React.useCallback(
    (next: CertificateTemplateElement[]) => {
      setHistory((prev) => [...prev.slice(-25), elements]);
      setFuture([]);
      setElements(next);
    },
    [elements]
  );

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1]!;
    setFuture((f) => [elements, ...f]);
    setHistory((h) => h.slice(0, -1));
    setElements(prev);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[0]!;
    setHistory((h) => [...h, elements]);
    setFuture((f) => f.slice(1));
    setElements(next);
  };

  const selected = elements.find((e) => e.id === selectedId) ?? null;

  const updateSelected = (patch: Partial<CertificateTemplateElement>) => {
    if (!selectedId) return;
    setElements((prev) =>
      prev.map((el) => (el.id === selectedId ? { ...el, ...patch } : el))
    );
  };

  const addElement = (
    type: CertificateTemplateElement["type"],
    label: string,
    content: string,
    widthMm = 80,
    heightMm = 16
  ) => {
    const id = `mks_${Date.now()}`;
    const newEl: CertificateTemplateElement = {
      id,
      type,
      label,
      content,
      xMm: 20,
      yMm: 40,
      widthMm,
      heightMm,
      fontFamily: "Helvetica",
      fontSizePt: 11,
      fontWeight: "normal",
      colorHex: "#0F172A",
      align: "left",
      zIndex: elements.length + 1,
    };
    commitElements([...elements, newEl]);
    setSelectedId(id);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const dxMm = (e.clientX - dragState.startX) / pxPerMm;
    const dyMm = (e.clientY - dragState.startY) / pxPerMm;
    const nextX = Math.max(
      0,
      Math.min(pageWidthMm - 10, Math.round(dragState.origXMm + dxMm))
    );
    const nextY = Math.max(
      0,
      Math.min(pageHeightMm - 10, Math.round(dragState.origYMm + dyMm))
    );
    setElements((prev) =>
      prev.map((el) => (el.id === dragState.id ? { ...el, xMm: nextX, yMm: nextY } : el))
    );
  };

  const handleApplyPreset = (key: string) => {
    const found = MARKSHEET_PRESETS.find((p) => p.key === key);
    if (!found) return;
    setPresetKey(found.key);
    setCanvasBorderColor(found.borderColor);
    setCanvasBgColor(found.bgColor);
    commitElements(found.elements);
  };

  const handleRandomStudent = async () => {
    setStatusMsg("Loading student...");
    try {
      const res = await fetch("/api/su/students?limit=25");
      const json = (await res.json()) as {
        ok?: boolean;
        data?: {
          students?: Array<{
            fullName: string;
            studentCode: string;
            courseName?: string;
          }>;
        };
      };
      const list = json.data?.students ?? [];
      if (list.length === 0) {
        setStatusMsg("No eligible students found.");
        return;
      }
      const picked = list[Math.floor(Math.random() * list.length)]!;
      setPreviewStudent({
        fullName: picked.fullName,
        studentCode: picked.studentCode,
        courseName: picked.courseName ?? "Course",
      });
      setStatusMsg(`Previewing: ${picked.fullName}`);
    } catch {
      setStatusMsg("Could not load students.");
    }
  };

  const resolvePreviewText = (text: string) => {
    if (!previewStudent) return text;
    return text
      .replace(/\{\{student_name\}\}/g, previewStudent.fullName)
      .replace(/\{\{student_id\}\}/g, previewStudent.studentCode)
      .replace(/\{\{course_name\}\}/g, previewStudent.courseName);
  };

  const handleSave = async (status: "draft" | "published") => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/su/templates/marksheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...template,
          elements,
          status,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { template: MarksheetTemplateRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setStatusMsg(json.error?.message ?? "Failed to save template.");
        return;
      }
      setTemplate(json.data.template);
      setStatusMsg(
        status === "published"
          ? `Published v${json.data.template.version}`
          : "Draft saved"
      );
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-border bg-background flex h-[calc(100vh-4rem)] flex-col overflow-hidden rounded-xl border">
      {/* Top Toolbar */}
      <div className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Link
            href="/su/marksheet-templates"
            className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium"
          >
            <ArrowLeft className="h-4 w-4" />
            Templates
          </Link>
          <span className="text-foreground text-sm font-semibold">{template.name}</span>
          <Badge variant={template.status === "published" ? "success" : "default"}>
            {template.status} v{template.version}
          </Badge>
          {statusMsg && <span className="text-xs text-emerald-600">{statusMsg}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Marksheet preset"
            value={presetKey}
            onChange={(e) => handleApplyPreset(e.target.value)}
            className="border-border bg-background h-8 rounded-md border px-2 text-xs"
          >
            {MARKSHEET_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleRandomStudent()}
          >
            <Shuffle className="mr-1 h-3.5 w-3.5" />
            Random Student
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleUndo}
            disabled={history.length === 0}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleRedo}
            disabled={future.length === 0}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant={showGrid ? "primary" : "outline"}
            onClick={() => setShowGrid((g) => !g)}
          >
            <Grid className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="px-1 font-mono text-xs">{Math.round(zoom * 100)}%</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setZoom((z) => Math.min(1.6, z + 0.1))}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => window.print()}
          >
            <Printer className="mr-1 h-3.5 w-3.5" />
            Print
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={saving}
            onClick={() => void handleSave("draft")}
          >
            <Save className="mr-1 h-3.5 w-3.5" />
            Save Draft
          </Button>
          <Button
            type="button"
            size="sm"
            loading={saving}
            onClick={() => void handleSave("published")}
          >
            <Sparkles className="mr-1 h-3.5 w-3.5" />
            Publish
          </Button>
        </div>
      </div>

      {/* 3-Column Workspace */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        <div className="border-border bg-surface/60 w-64 shrink-0 space-y-3 overflow-y-auto border-r p-3">
          <div className="border-border bg-background grid grid-cols-3 gap-1 rounded-lg border p-1 text-xs">
            {(["elements", "layers", "variables"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setLeftTab(t)}
                className={`rounded-md py-1 font-medium capitalize ${
                  leftTab === t ? "bg-primary text-primary-foreground" : "text-muted"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {leftTab === "elements" && (
            <div className="space-y-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                onClick={() => addElement("text", "Text Block", "New Text")}
              >
                <Type className="mr-2 h-3.5 w-3.5" />
                Add Text
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                onClick={() =>
                  addElement(
                    "marks_table",
                    "Subject Marks Table",
                    "{{subjects_table}}",
                    180,
                    90
                  )
                }
              >
                <Plus className="mr-2 h-3.5 w-3.5" />
                Subject Marks Table
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                onClick={() =>
                  addElement(
                    "placeholder",
                    "Result Summary",
                    "Result: {{result}} ({{grade}})",
                    160,
                    14
                  )
                }
              >
                <Plus className="mr-2 h-3.5 w-3.5" />
                Result Summary
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                onClick={() =>
                  addElement("image", "Student Photo", "{{student_photo}}", 28, 32)
                }
              >
                <Plus className="mr-2 h-3.5 w-3.5" />
                Student Photo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                onClick={() =>
                  addElement("qr_code", "Verification QR", "{{qr_code}}", 24, 24)
                }
              >
                <Plus className="mr-2 h-3.5 w-3.5" />
                Verification QR
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                onClick={() => addElement("divider", "Divider Line", "", 180, 2)}
              >
                <Plus className="mr-2 h-3.5 w-3.5" />
                Divider Line
              </Button>
            </div>
          )}

          {leftTab === "layers" && (
            <div className="space-y-1.5">
              {elements.map((el) => (
                <div
                  key={el.id}
                  onClick={() => setSelectedId(el.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-md border px-2 py-1.5 text-xs ${
                    selectedId === el.id
                      ? "border-primary bg-primary/10 font-medium"
                      : "border-border bg-background"
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Layers className="text-muted h-3 w-3" />
                    {el.label}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setElements((prev) =>
                          prev.map((item) =>
                            item.id === el.id
                              ? { ...item, visible: item.visible === false }
                              : item
                          )
                        );
                      }}
                    >
                      {el.visible === false ? (
                        <EyeOff className="text-muted h-3 w-3" />
                      ) : (
                        <Eye className="text-muted h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setElements((prev) =>
                          prev.map((item) =>
                            item.id === el.id ? { ...item, locked: !item.locked } : item
                          )
                        );
                      }}
                    >
                      {el.locked ? (
                        <Lock className="h-3 w-3 text-amber-600" />
                      ) : (
                        <Unlock className="text-muted h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {leftTab === "variables" && (
            <div className="space-y-1">
              {VARIABLES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    if (selected) {
                      updateSelected({ content: `${selected.content} ${v}`.trim() });
                    }
                  }}
                  className="border-border bg-background hover:bg-surface-muted block w-full rounded border px-2 py-1 text-left font-mono text-[11px]"
                >
                  {v}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Center A4 Canvas */}
        <div
          className="flex flex-1 items-start justify-center overflow-auto bg-slate-100 p-8"
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDragState(null)}
        >
          <div
            className="relative border border-slate-300 bg-white shadow-xl select-none"
            style={{
              width: `${pageWidthMm * pxPerMm}px`,
              height: `${pageHeightMm * pxPerMm}px`,
              backgroundColor: canvasBgColor,
              border: `2px solid ${canvasBorderColor}`,
              backgroundImage: showGrid
                ? "radial-gradient(#cbd5e1 1px, transparent 1px)"
                : undefined,
              backgroundSize: showGrid
                ? `${10 * pxPerMm}px ${10 * pxPerMm}px`
                : undefined,
            }}
          >
            {elements.map((el) => {
              if (el.visible === false) return null;
              const isSelected = el.id === selectedId;
              return (
                <div
                  key={el.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedId(el.id);
                    if (el.locked) return;
                    setDragState({
                      id: el.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origXMm: el.xMm,
                      origYMm: el.yMm,
                    });
                  }}
                  style={{
                    position: "absolute",
                    left: `${el.xMm * pxPerMm}px`,
                    top: `${el.yMm * pxPerMm}px`,
                    width: `${el.widthMm * pxPerMm}px`,
                    height: `${el.heightMm * pxPerMm}px`,
                    fontSize: `${el.fontSizePt * zoom}px`,
                    fontWeight: el.fontWeight,
                    color: el.colorHex,
                    backgroundColor: el.backgroundColorHex ?? "transparent",
                    border: el.borderColorHex
                      ? `1px solid ${el.borderColorHex}`
                      : undefined,
                    textAlign: el.align,
                    zIndex: el.zIndex ?? 1,
                  }}
                  className={`cursor-move p-1 whitespace-pre-wrap ${
                    isSelected
                      ? "ring-2 ring-blue-600"
                      : "hover:ring-1 hover:ring-blue-300"
                  }`}
                >
                  {el.type === "marks_table" ? (
                    <div className="h-full w-full overflow-hidden text-[10px]">
                      <div className="grid grid-cols-5 border-b border-slate-300 bg-slate-200/70 p-1 font-bold">
                        <span>Subject</span>
                        <span>Max</span>
                        <span>Pass</span>
                        <span>Obtained</span>
                        <span>Result</span>
                      </div>
                      <div className="p-1 text-slate-500">
                        Dynamic subject marks rows render here...
                      </div>
                    </div>
                  ) : (
                    resolvePreviewText(el.content)
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Properties Panel */}
        <div className="border-border bg-surface/60 w-72 shrink-0 space-y-4 overflow-y-auto border-l p-3">
          {selected ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">{selected.label}</span>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const copy = {
                        ...selected,
                        id: `mks_${Date.now()}`,
                        xMm: selected.xMm + 5,
                        yMm: selected.yMm + 5,
                      };
                      commitElements([...elements, copy]);
                      setSelectedId(copy.id);
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      commitElements(elements.filter((e) => e.id !== selected.id));
                      setSelectedId(null);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Input
                  label="X (mm)"
                  type="number"
                  value={String(selected.xMm)}
                  onChange={(e) => updateSelected({ xMm: Number(e.target.value) || 0 })}
                />
                <Input
                  label="Y (mm)"
                  type="number"
                  value={String(selected.yMm)}
                  onChange={(e) => updateSelected({ yMm: Number(e.target.value) || 0 })}
                />
                <Input
                  label="Width (mm)"
                  type="number"
                  value={String(selected.widthMm)}
                  onChange={(e) =>
                    updateSelected({ widthMm: Math.max(5, Number(e.target.value) || 10) })
                  }
                />
                <Input
                  label="Height (mm)"
                  type="number"
                  value={String(selected.heightMm)}
                  onChange={(e) =>
                    updateSelected({
                      heightMm: Math.max(2, Number(e.target.value) || 10),
                    })
                  }
                />
              </div>

              <div>
                <label className="text-muted mb-1 block text-xs">
                  Content / Variable
                </label>
                <textarea
                  className="border-border bg-background w-full rounded-md border p-2 text-xs"
                  rows={3}
                  value={selected.content}
                  onChange={(e) => updateSelected({ content: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Input
                  label="Font Size (pt)"
                  type="number"
                  value={String(selected.fontSizePt)}
                  onChange={(e) =>
                    updateSelected({
                      fontSizePt: Math.max(6, Number(e.target.value) || 10),
                    })
                  }
                />
                <Input
                  label="Text Color"
                  type="color"
                  value={selected.colorHex}
                  onChange={(e) => updateSelected({ colorHex: e.target.value })}
                />
              </div>
            </>
          ) : (
            <p className="text-muted text-xs">
              Select any element on the A4 marksheet canvas to edit its properties.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
