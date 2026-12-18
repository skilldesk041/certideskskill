import "server-only";
import QRCode from "qrcode";
import { PDFDocument } from "pdf-lib";
import { launchPrintChromium } from "./chromium-certificate-pdf";
import { buildMarksheetDocument } from "./marksheet-document";
import { AuthError } from "@/lib/security/session";
import { finishPressPage } from "./certificate-press";
import {
  printPageGeometry,
  type CertificatePressOptions,
} from "./certificate-press-options";
import type { MarksheetTemplateRecord } from "@/types/templates";
import type { StudentMarksheetRecord } from "@/types/academic";

export type MarksheetPrintItem = {
  template: MarksheetTemplateRecord;
  record: StudentMarksheetRecord;
  verifyUrl: string;
  instituteName: string;
};

export async function renderMarksheetHtml(item: MarksheetPrintItem) {
  const svg = await QRCode.toString(item.verifyUrl, { type: "svg", margin: 4 });
  const qr = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  return buildMarksheetDocument(item.template, item.record, qr, item.instituteName);
}

export async function renderMarksheetBatch(
  items: MarksheetPrintItem[],
  options?: CertificatePressOptions
) {
  const browser = await launchPrintChromium();
  if (!browser)
    throw new AuthError(
      503,
      "PRINT_RENDERER_UNAVAILABLE",
      "The marksheet print renderer is unavailable."
    );
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    const merged = await PDFDocument.create();
    for (const item of items) {
      const widthMm = item.template.orientation === "landscape" ? 297 : 210;
      const heightMm = widthMm === 297 ? 210 : 297;
      const html = await renderMarksheetHtml(item);
      const geometry = options
        ? printPageGeometry(widthMm, heightMm, options)
        : undefined;
      const printHtml =
        options && geometry
          ? html.replace(
              "</style>",
              `@page{size:${geometry.widthMm}mm ${geometry.heightMm}mm;margin:${Math.max(9, options.safeMarginMm) + geometry.insetMm}mm}</style>`
            )
          : html;
      await page.setContent(printHtml, { waitUntil: "domcontentloaded", timeout: 10000 });
      await page.evaluate(async () => {
        await Promise.race([
          Promise.all([
            document.fonts.ready,
            ...Array.from(document.images, (image) =>
              image.decode().catch(() => undefined)
            ),
          ]),
          new Promise((resolve) => setTimeout(resolve, 4000)),
        ]);
      });
      if (options) {
        const bad = await page.evaluate(() =>
          Array.from(document.images).flatMap((image) => {
            if (
              image.currentSrc.startsWith("data:image/svg+xml") ||
              /\.svg(?:\?|$)/i.test(image.currentSrc)
            )
              return [];
            const ratio =
              getComputedStyle(image).objectFit === "contain"
                ? Math.min(
                    image.clientWidth / image.naturalWidth,
                    image.clientHeight / image.naturalHeight
                  )
                : Math.max(
                    image.clientWidth / image.naturalWidth,
                    image.clientHeight / image.naturalHeight
                  );
            return !image.naturalWidth || 96 / ratio < 300 ? [image.alt || "Image"] : [];
          })
        );
        if (bad.length)
          throw new AuthError(
            422,
            "PRINT_IMAGE_RESOLUTION",
            "Supply 300 DPI images at the placed size: " + bad.join(", ")
          );
      }
      const rendered = await PDFDocument.load(
        await page.pdf({ printBackground: true, preferCSSPageSize: true })
      );
      for (const index of rendered.getPageIndices()) {
        if (!options) {
          const [sheet] = await merged.copyPages(rendered, [index]);
          merged.addPage(sheet!);
          continue;
        }
        const single = await PDFDocument.create();
        const [pageCopy] = await single.copyPages(rendered, [index]);
        single.addPage(pageCopy!);
        const finished = await finishPressPage(
          await single.save(),
          { widthMm, heightMm },
          options
        );
        const [sheet] = await merged.copyPages(finished, [0]);
        merged.addPage(sheet!);
      }
    }
    return await merged.save();
  } finally {
    await browser.close();
  }
}
