import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { chromium } from "playwright-core";
import QRCode from "qrcode";
import { certificatePressSchema } from "@/lib/pdf/certificate-press-options";
import { exportCertificatePress, finishPressPage } from "@/lib/pdf/certificate-press";
import { buildCertificateDocumentHtml } from "@/lib/pdf/certificate-html";
import { buildRoyalAcademicTemplate, ROYAL_DEMO_VALUES } from "@/lib/pdf/royal-academic";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/session", () => ({
  AuthError: class extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));

const template = buildRoyalAcademicTemplate();
const verifyUrl = "https://example.test/verify/certificate/demo";
const item = {
  template,
  placeholders: ROYAL_DEMO_VALUES,
  verifyUrl,
  filename: "Demo.pdf",
};
const pt = (mm: number) => (mm * 72) / 25.4;
const executablePath = process.env.CERTIFICATE_VISUAL_CHROMIUM;
const browserTest = executablePath && existsSync(executablePath) ? it : it.skip;

describe("certificate prepress", () => {
  it("sets an exact A4 trim, 3 mm bleed, and crop mark area", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const options = certificatePressSchema.parse({ bleedMm: "3", cropMarks: "1" });
    const packed = await finishPressPage(await pdf.save(), template, options);
    const page = packed.getPage(0);
    expect(page.getWidth()).toBeCloseTo(pt(313));
    expect(page.getHeight()).toBeCloseTo(pt(226));
    expect(page.getTrimBox().x).toBeCloseTo(pt(8));
    expect(page.getTrimBox().width).toBeCloseTo(pt(297));
    expect(page.getTrimBox().height).toBeCloseTo(pt(210));
    expect(page.getBleedBox().x).toBeCloseTo(pt(5));
    expect(page.getBleedBox().width).toBeCloseTo(pt(303));
  });

  it("rejects invalid print settings", () => {
    expect(certificatePressSchema.safeParse({ format: "cdr" }).success).toBe(false);
    expect(certificatePressSchema.safeParse({ bleedMm: "7" }).success).toBe(false);
    expect(certificatePressSchema.safeParse({ cropMarks: "false" }).success).toBe(false);
  });

  browserTest(
    "preserves preview artwork inside the trim when adding a print layout",
    async () => {
      const browser = await chromium.launch({
        executablePath: executablePath!,
        headless: true,
      });
      try {
        const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
        await page.route("https://fonts.googleapis.com/**", (route) =>
          route.fulfill({ body: "", contentType: "text/css" })
        );
        const qrDataUrl = await QRCode.toDataURL(verifyUrl);
        const render = async (printLayout?: { bleedMm: number; cropMarks: boolean }) => {
          await page.setContent(
            buildCertificateDocumentHtml({ ...item, qrDataUrl, printLayout })
          );
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(Array.from(document.images, (image) => image.decode()));
          });
          const box = (await page.locator(".certidesk-a4-canvas").boundingBox())!;
          return page.screenshot({
            clip: { x: box.x + 3, y: box.y + 3, width: 1116, height: 787 },
          });
        };
        const baseline = await render();
        // Use a whole CSS-pixel inset to avoid subpixel antialiasing differences.
        const bleed = await render({ bleedMm: (20 * 25.4) / 96, cropMarks: false });
        const meanDifference = await page.evaluate(
          async (frames) => {
            const pixels = await Promise.all(
              frames.map(async (frame) => {
                const image = new Image();
                image.src = `data:image/png;base64,${frame}`;
                await image.decode();
                const canvas = document.createElement("canvas");
                canvas.width = image.width;
                canvas.height = image.height;
                const context = canvas.getContext("2d")!;
                context.drawImage(image, 0, 0);
                return context.getImageData(0, 0, image.width, image.height).data;
              })
            );
            const [expected, actual] = pixels;
            if (!expected || !actual || expected.length !== actual.length) return 255;
            return (
              expected.reduce(
                (sum, value, index) => sum + Math.abs(value - actual[index]!),
                0
              ) / expected.length
            );
          },
          [baseline.toString("base64"), bleed.toString("base64")]
        );
        // Chromium may round decorative SVG edge colours by one channel unit.
        expect(meanDifference).toBeLessThan(0.01);
      } finally {
        await browser.close();
      }
    },
    30_000
  );

  browserTest(
    "exports a real multi-page PDF and rejects a visible low-resolution image",
    async () => {
      const previous = process.env.CHROMIUM_EXECUTABLE_PATH;
      process.env.CHROMIUM_EXECUTABLE_PATH = executablePath;
      try {
        const options = certificatePressSchema.parse({
          format: "corel",
          bleedMm: "3",
          cropMarks: "1",
        });
        const file = await exportCertificatePress([item, item], options, true);
        expect(file.name).toBe("Certificates-Print.pdf");
        expect(file.mime).toBe("application/pdf");
        const pdf = await PDFDocument.load(file.bytes);
        expect(pdf.getPageCount()).toBe(2);
        expect(pdf.getPage(0).getTrimBox().width).toBeCloseTo(pt(297));
        const tinyPhoto =
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=";
        await expect(
          exportCertificatePress(
            [
              {
                ...item,
                placeholders: { ...item.placeholders, student_photo: tinyPhoto },
              },
            ],
            options,
            false
          )
        ).rejects.toMatchObject({ code: "PRINT_IMAGE_RESOLUTION" });
      } finally {
        if (previous === undefined) delete process.env.CHROMIUM_EXECUTABLE_PATH;
        else process.env.CHROMIUM_EXECUTABLE_PATH = previous;
      }
    },
    40_000
  );
});
