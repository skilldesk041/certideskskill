import { expect, it, vi } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import {
  buildMarksheetDocument,
  DEMO_MARKSHEET,
  MARKSHEET_DESIGNS,
} from "@/lib/pdf/marksheet-document";
import { renderMarksheetBatch } from "@/lib/pdf/marksheet-pdf";
import type { MarksheetTemplateRecord } from "@/types/templates";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/session", () => ({
  AuthError: class extends Error {},
}));

const template: MarksheetTemplateRecord = {
  id: "demo",
  name: "Demo marksheet",
  orientation: "portrait",
  headerTitle: "Statement of Marks",
  footerNote: "Verified record",
  watermarkText: "",
  status: "published",
  version: 1,
  updatedBy: "test",
  createdAt: "2026-06-15",
  updatedAt: "2026-06-15",
  columns: [
    { key: "subjectName", label: "Subject", widthPercent: 40, align: "left" },
    { key: "maxMarks", label: "Maximum", widthPercent: 15, align: "center" },
    { key: "obtainedMarks", label: "Obtained", widthPercent: 15, align: "center" },
  ],
};

it("renders populated, distinct designs and safely escapes student and subject values", () => {
  for (const [design] of MARKSHEET_DESIGNS) {
    const html = buildMarksheetDocument({ ...template, design }, DEMO_MARKSHEET, "");
    expect(html).toContain(`<main class="${design}">`);
    expect(html).toContain("Anjali Verma");
    expect(html).toContain("Spreadsheet Applications");
    expect(html).toContain("83.00%");
    expect(html).toContain("Practical");
    expect(html).not.toContain("{{student_name}}");
  }
  const escaped = buildMarksheetDocument(
    template,
    { ...DEMO_MARKSHEET, studentName: "<script>demo</script>" },
    ""
  );
  expect(escaped).toContain("&lt;script&gt;demo&lt;/script&gt;");
  expect(escaped).not.toContain("<script>");
});

it.skipIf(!process.env.MARKSHEET_VISUAL_CHROMIUM)(
  "renders both A4 orientations and paginates long subject tables",
  async () => {
    const record = {
      ...DEMO_MARKSHEET,
      marks: Array.from({ length: 70 }, (_, i) => ({
        ...DEMO_MARKSHEET.marks[i % 5]!,
        subjectId: String(i),
        subjectName: `Subject ${i + 1}`,
      })),
    };
    const common = {
      instituteName: "Demo",
      verifyUrl: "https://example.test/verify/marksheet/demo",
    };
    const pdf = await PDFDocument.load(
      await renderMarksheetBatch([
        { ...common, template, record },
        {
          ...common,
          template: { ...template, orientation: "landscape" },
          record: DEMO_MARKSHEET,
        },
      ])
    );
    expect(pdf.getPageCount()).toBeGreaterThan(2);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28, 0);
    const last = pdf.getPage(pdf.getPageCount() - 1);
    expect(last.getWidth()).toBeCloseTo(841.89, 0);
    expect(last.node.Resources()?.has(PDFName.of("Font"))).toBe(true);
  },
  60_000
);
