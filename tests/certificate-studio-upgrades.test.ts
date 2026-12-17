import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  alignCertificateAxis,
  certificateBoxBounds,
  resizeCertificateBox,
} from "@/lib/pdf/certificate-geometry";
import { buildCertificateCanvasInnerHtml } from "@/lib/pdf/certificate-html";
import { buildSbciNavyGoldTemplate } from "@/lib/pdf/certificate-presets";
import { validateCertificateBeforeExport } from "@/lib/pdf/certificate-validation";
import {
  renderBulkCertificatesPdfBuffer,
  renderCertificatePdfBuffer,
} from "@/lib/pdf/renderer";
import { buildCertificatePrintData } from "@/services/certificate-print-data";
import type { StudentRecord } from "@/types/domain";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/pdf/chromium-certificate-pdf", () => ({
  renderCertificateChromiumPdfBuffer: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/firebase/firestore", () => ({
  institutesCollection: () => ({
    doc: () => ({ get: async () => ({ data: () => ({ name: "Test Institute" }) }) }),
  }),
}));

const photo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6GQAAAAASUVORK5CYII=";
const verifyUrl = "https://example.com/verify/certificate/test";

describe("certificate editor transforms", () => {
  it("keeps the opposite corner and aspect ratio when resizing a rotated image", () => {
    const image = { xMm: 20, yMm: 30, widthMm: 24, heightMm: 32, rotationDeg: 90 };
    const next = resizeCertificateBox(image, "se", { x: -16, y: 12 }, true);
    expect(next).toEqual({ xMm: 6, yMm: 28, widthMm: 36, heightMm: 48 });
    expect(certificateBoxBounds({ ...next, rotationDeg: 90 }).right).toBeCloseTo(
      certificateBoxBounds(image).right
    );
  });

  it("snaps to an alignment line while keeping the object on the page", () => {
    expect(alignCertificateAxis(20, 40, 100, 9, [50], 2)).toEqual({
      delta: 10,
      guide: 50,
    });
    expect(alignCertificateAxis(20, 40, 100, 90, [101], 2)).toEqual({
      delta: 60,
      guide: undefined,
    });
  });

  it("checks the rotated bounds rather than just the unrotated box", () => {
    const template = buildSbciNavyGoldTemplate();
    template.elements[0] = {
      ...template.elements[0]!,
      type: "text",
      yMm: 0,
      rotationDeg: 45,
    };
    expect(validateCertificateBeforeExport({ template }).errors).toEqual([
      expect.stringContaining("Institute Logo"),
    ]);
  });

  it("allows a picture to bleed off the page without allowing it to disappear entirely", () => {
    const template = buildSbciNavyGoldTemplate();
    const logo = template.elements[0]!;
    template.elements[0] = { ...logo, xMm: -10, widthMm: 80 };
    const cropped = validateCertificateBeforeExport({ template });
    expect(cropped.valid).toBe(true);
    expect(cropped.warnings).toContain(
      'Image "Institute Logo" will be cropped at the paper edge.'
    );
    template.elements[0] = { ...logo, xMm: -100 };
    expect(validateCertificateBeforeExport({ template }).valid).toBe(false);
  });
});

describe("certificate student data and export", () => {
  const student = {
    id: "student",
    instituteId: "institute",
    batchId: "batch",
    batchName: "Batch A",
    courseName: "Computing",
    photoUrl: "",
    photoDataUrl: photo,
  } as StudentRecord;
  const certificate = {
    studentName: "Student Name",
    studentCode: "ST001",
    instituteId: "institute",
    instituteName: "Test Institute",
    certificateNumber: "CERT-001",
    issuedAt: "2026-05-01T00:00:00Z",
    courseName: "Computing",
    grade: "A+",
    status: "issued",
  } as const;
  const result = {
    instituteId: "institute",
    examId: "DIRECT_1",
    examTitle: "Final Exam",
    batchName: "Batch A",
    totalMax: 100,
    totalObtained: 79.5,
    percentage: 79.5,
    grade: "A",
    result: "PASS",
    published: true,
    createdAt: "2026-04-01T00:00:00Z",
  };
  const db = (...results: (typeof result)[]): FirebaseFirestore.Firestore =>
    ({
      collection: (collection: string) => ({
        where: () => ({
          get: async () => ({
            docs:
              collection === "marksheets"
                ? results.map((data) => ({ data: () => data }))
                : [],
          }),
        }),
      }),
    }) as unknown as FirebaseFirestore.Firestore;

  it("uses the student's stored photo and the actual published percentage", async () => {
    const data = await buildCertificatePrintData(
      db(result, {
        ...result,
        instituteId: "other-institute",
      }),
      certificate,
      student
    );
    expect(data).toMatchObject({
      student_photo: photo,
      marks: "79.5 / 100",
      percentage: "79.5",
      grade: "A",
    });
  });

  it("hides results when multiple applicable marksheets exist", async () => {
    const data = await buildCertificatePrintData(
      db(result, {
        ...result,
        examId: "DIRECT_2",
      }),
      certificate,
      student
    );
    expect(data.percentage).toBe("");
    const html = buildCertificateCanvasInnerHtml({
      template: buildSbciNavyGoldTemplate(),
      placeholders: data,
      qrDataUrl: photo,
    });
    expect(html).not.toContain("Final Exam");
    expect(html).not.toContain("Grade A+");
    expect(html).toContain("object-fit:cover;object-position:50% 35%");
    expect(html).toContain(photo);
  });

  it("renders the same photo-bearing template as a single PDF and in a bulk PDF", async () => {
    const template = buildSbciNavyGoldTemplate();
    const placeholders = await buildCertificatePrintData(
      db(result),
      certificate,
      student
    );
    const item = { template, placeholders, verifyUrl };
    const [single, bulk] = await Promise.all([
      renderCertificatePdfBuffer(item),
      renderBulkCertificatesPdfBuffer([item, item]),
    ]);
    const singlePdf = await PDFDocument.load(single);
    const bulkPdf = await PDFDocument.load(bulk);
    expect(singlePdf.getPageCount()).toBe(1);
    expect(bulkPdf.getPageCount()).toBe(2);
    // The two image resources are the QR code and the stored student photo.
    expect(singlePdf.getPage(0).node.Resources()?.toString()).toContain("/Image-");
    expect(
      singlePdf
        .getPage(0)
        .node.Resources()
        ?.toString()
        .match(/\/Image-/g)
    ).toHaveLength(2);
    expect(bulkPdf.getPage(1).getSize()).toEqual(singlePdf.getPage(0).getSize());
  });

  it("renders a legacy photo variable as a zoomable image with independent borders", () => {
    const preset = buildSbciNavyGoldTemplate();
    const photoElement = preset.elements.find(({ id }) => id === "el_student_photo")!;
    const template = {
      ...preset,
      showPageBorder: false,
      elements: [
        {
          ...photoElement,
          type: "placeholder" as const,
          content: "{{student_name}} {{studentPhotoUrl}}",
          imageZoom: 2.5,
          borderColorHex: "#1122FF",
        },
      ],
    };
    const args = { placeholders: { student_photo: photo }, qrDataUrl: photo };
    const render = () => buildCertificateCanvasInnerHtml({ ...args, template });
    const unframed = render();
    expect(unframed).toContain(`src="${photo}"`);
    expect(unframed).toContain("width:250%;height:250%");
    expect(unframed).not.toContain("inset:8mm;border");
    expect(unframed).not.toContain("border:1.5px solid #1122FF");
    template.elements[0] = { ...template.elements[0]!, showImageBorder: true };
    template.showPageBorder = true;
    expect(render()).toContain("border:1.5px solid #1122FF");
    expect(render()).toContain("inset:8mm;border");
  });
});
