import "server-only";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { zipSync } from "fflate";
import { PDFDocument, rgb } from "pdf-lib";
import { AuthError } from "@/lib/security/session";
import { certificateBoxBounds } from "./certificate-geometry";
import { renderCertificateChromiumBatch } from "./chromium-certificate-pdf";
import {
  printPageGeometry,
  PSD_MAX_PAGES,
  type CertificatePressOptions,
} from "./certificate-press-options";
import type { CertificatePlaceholderValues } from "./certificate-placeholders";
import type { CertificateTemplateRecord } from "@/types/templates";
import { convertPrintPdfToPsd, supportsPrintPsd } from "./print-psd";

const run = promisify(execFile);
const PT = 72 / 25.4;
const MAX_OUTPUT = 80 * 1024 * 1024;

type PrintItem = {
  template: CertificateTemplateRecord;
  placeholders: CertificatePlaceholderValues;
  verifyUrl: string;
  filename: string;
};

function availableFile(value: string | undefined) {
  return value && isAbsolute(value) && existsSync(value) ? value : undefined;
}

const converterSettings = () => ({
  cairo:
    availableFile(process.env.CERTIFICATE_PDFTOCAIRO_PATH) ??
    availableFile(process.platform !== "win32" ? "/usr/bin/pdftocairo" : undefined),
  ghostscript: availableFile(process.env.CERTIFICATE_GHOSTSCRIPT_PATH),
  cmyk: availableFile(process.env.CERTIFICATE_CMYK_ICC_PATH),
});

export function getCertificatePressCapabilities() {
  const { cairo, ghostscript, cmyk } = converterSettings();
  return {
    svg: Boolean(cairo),
    eps: Boolean(cairo),
    cmyk: Boolean(ghostscript && cmyk),
    psd: supportsPrintPsd(),
    nativeCdr: false,
  };
}

export async function finishPressPage(
  source: Uint8Array,
  template: Pick<CertificateTemplateRecord, "widthMm" | "heightMm">,
  options: CertificatePressOptions
) {
  const pdf = await PDFDocument.load(source);
  if (pdf.getPageCount() !== 1)
    throw new AuthError(
      422,
      "PRINT_PAGE_COUNT",
      "Each certificate must render on one page."
    );
  const page = pdf.getPage(0);
  const geometry = printPageGeometry(template.widthMm, template.heightMm, options);
  const width = template.widthMm * PT;
  const height = template.heightMm * PT;
  const inset = geometry.insetMm * PT;
  const bleed = options.bleedMm * PT;
  page.setSize(geometry.widthMm * PT, geometry.heightMm * PT);
  page.setTrimBox(inset, inset, width, height);
  page.setBleedBox(inset - bleed, inset - bleed, width + 2 * bleed, height + 2 * bleed);
  if (options.cropMarks) {
    const gap = bleed + PT;
    const mark = 3 * PT;
    for (const sideX of [-1, 1]) {
      for (const sideY of [-1, 1]) {
        const x = inset + (sideX > 0 ? width : 0);
        const y = inset + (sideY > 0 ? height : 0);
        page.drawLine({
          start: { x: x + sideX * gap, y },
          end: { x: x + sideX * (gap + mark), y },
          color: rgb(0, 0, 0),
          thickness: 0.35,
        });
        page.drawLine({
          start: { x, y: y + sideY * gap },
          end: { x, y: y + sideY * (gap + mark) },
          color: rgb(0, 0, 0),
          thickness: 0.35,
        });
      }
    }
  }
  return pdf;
}

export async function convertPrintPdf(
  source: Uint8Array,
  format: "eps" | "svg",
  title: string
) {
  const { cairo } = converterSettings();
  if (!cairo)
    throw new AuthError(
      503,
      "VECTOR_EXPORT_UNAVAILABLE",
      "The print server has no SVG/EPS converter configured."
    );
  const temp = await mkdtemp(join(tmpdir(), "certidesk-vector-"));
  try {
    const pages = (await PDFDocument.load(source)).getPageCount();
    const input = join(temp, "document.pdf");
    await writeFile(/* turbopackIgnore: true */ input, source);
    const files: Record<string, Uint8Array> = {};
    let size = 0;
    for (let index = 1; index <= pages; index++) {
      const name = `${title}${pages > 1 ? "-" + index : ""}.${format}`;
      const output = join(temp, name);
      await run(
        cairo,
        [
          `-${format}`,
          "-r",
          "300",
          "-f",
          String(index),
          "-l",
          String(index),
          input,
          output,
        ],
        { timeout: 20000, maxBuffer: 64000, windowsHide: true }
      );
      size += (await stat(/* turbopackIgnore: true */ output)).size;
      if (size > MAX_OUTPUT)
        throw new AuthError(
          413,
          "PRINT_EXPORT_TOO_LARGE",
          "Export fewer pages in one batch."
        );
      files[name] = await readFile(/* turbopackIgnore: true */ output);
    }
    if (pages > 1)
      return {
        bytes: zipSync(files, { level: 0 }),
        name: title + ".zip",
        mime: "application/zip",
      };
    const [name, bytes] = Object.entries(files)[0]!;
    return {
      name,
      bytes,
      mime: format === "eps" ? "application/postscript" : "image/svg+xml",
    };
  } finally {
    await rm(temp, { recursive: true, force: true }).catch(() => undefined);
  }
}

function safeMarginWarnings(items: PrintItem[], margin: number) {
  if (!margin) return [];
  const warnings: string[] = [];
  for (const { template } of items) {
    for (const element of template.elements) {
      if (element.visible === false || element.opacity === 0) continue;
      const { left, top, right, bottom } = certificateBoxBounds(element);
      const intentionalBleed =
        element.type === "image" &&
        left <= 0 &&
        top <= 0 &&
        right >= template.widthMm &&
        bottom >= template.heightMm;
      if (
        !intentionalBleed &&
        (left < margin ||
          top < margin ||
          right > template.widthMm - margin ||
          bottom > template.heightMm - margin)
      ) {
        warnings.push(`${element.label} crosses the ${margin} mm safe margin.`);
      }
    }
  }
  return [...new Set(warnings)];
}

export async function exportCertificatePress(
  items: PrintItem[],
  options: CertificatePressOptions,
  bulk: boolean
) {
  const { cairo, ghostscript, cmyk } = converterSettings();
  const vector = options.format === "svg" || options.format === "eps";
  const psd = options.format === "psd";
  if (psd && items.length > PSD_MAX_PAGES)
    throw new AuthError(
      413,
      "PSD_EXPORT_TOO_LARGE",
      "Select up to 12 certificates for PSD export."
    );
  if (vector && !cairo)
    throw new AuthError(
      503,
      "VECTOR_EXPORT_UNAVAILABLE",
      "The print server has no SVG/EPS converter configured. Choose CorelDRAW-compatible PDF."
    );
  if (options.colorProfile === "cmyk" && (!ghostscript || !cmyk)) {
    throw new AuthError(
      503,
      "COLOR_PROFILE_UNAVAILABLE",
      "The print server has no CMYK converter and ICC profile configured."
    );
  }
  if ((vector || psd) && options.colorProfile === "cmyk")
    throw new AuthError(
      400,
      "INVALID_COLOR_PROFILE",
      "Choose print-ready PDF for CMYK conversion."
    );
  if (
    items.some(({ template }) => template.widthMm !== 297 || template.heightMm !== 210)
  ) {
    throw new AuthError(
      422,
      "PRINT_SIZE_UNSUPPORTED",
      "Professional export requires an A4 landscape certificate (297 × 210 mm). Use the standard PDF for legacy portrait templates."
    );
  }
  const sources = await renderCertificateChromiumBatch(items, options);
  if (!sources)
    throw new AuthError(
      503,
      "PRINT_RENDERER_UNAVAILABLE",
      "The professional print renderer is unavailable."
    );
  const temporary =
    vector || options.colorProfile === "cmyk"
      ? await mkdtemp(join(tmpdir(), "certidesk-press-"))
      : undefined;
  try {
    const merged = await PDFDocument.create();
    const files: Record<string, Uint8Array> = {};
    let totalBytes = 0;
    for (const [index, source] of sources.entries()) {
      const item = items[index]!;
      const pdf = await finishPressPage(source, item.template, options);
      if (vector && temporary && cairo) {
        const input = join(temporary, `sheet-${index}.pdf`);
        const output = join(temporary, `sheet-${index}.${options.format}`);
        await writeFile(input, await pdf.save());
        await run(
          cairo,
          [`-${options.format}`, "-r", "300", "-f", "1", "-l", "1", input, output],
          {
            timeout: 20_000,
            maxBuffer: 64_000,
            windowsHide: true,
          }
        );
        totalBytes += (await stat(output)).size;
        if (totalBytes > MAX_OUTPUT)
          throw new AuthError(
            413,
            "PRINT_EXPORT_TOO_LARGE",
            "Export fewer certificates in one batch."
          );
        files[
          `${bulk ? `${index + 1}-` : ""}${item.filename.replace(/\.pdf$/i, "")}.${options.format}`
        ] = await readFile(output);
      } else {
        const [page] = await merged.copyPages(pdf, [0]);
        merged.addPage(page!);
      }
    }
    const warnings = safeMarginWarnings(items, options.safeMarginMm);
    if (vector) {
      const mime = options.format === "svg" ? "image/svg+xml" : "application/postscript";
      const [name, bytes] = Object.entries(files)[0]!;
      return bulk
        ? {
            bytes: zipSync(files, { level: 0 }),
            name: `Certificates-${options.format.toUpperCase()}.zip`,
            mime: "application/zip",
            warnings,
          }
        : { name, bytes, mime, warnings };
    }
    let bytes = await merged.save();
    if (temporary && ghostscript && cmyk && options.colorProfile === "cmyk") {
      const input = join(temporary, "press-rgb.pdf");
      const output = join(temporary, "press-cmyk.pdf");
      await writeFile(input, bytes);
      await run(
        ghostscript,
        [
          "-dSAFER",
          "-dBATCH",
          "-dNOPAUSE",
          "-sDEVICE=pdfwrite",
          "-sColorConversionStrategy=CMYK",
          "-dDownsampleColorImages=false",
          "-dDownsampleGrayImages=false",
          "-dDownsampleMonoImages=false",
          `-sOutputICCProfile=${cmyk}`,
          `-sOutputFile=${output}`,
          input,
        ],
        { timeout: 25_000, maxBuffer: 64_000, windowsHide: true }
      );
      if ((await stat(output)).size > MAX_OUTPUT)
        throw new AuthError(
          413,
          "PRINT_EXPORT_TOO_LARGE",
          "Export fewer certificates in one batch."
        );
      const converted = await PDFDocument.load(await readFile(output));
      if (converted.getPageCount() !== merged.getPageCount())
        throw new Error("Print converter changed the page count.");
      for (const [index, page] of converted.getPages().entries()) {
        const original = merged.getPage(index);
        const trim = original.getTrimBox();
        const bleed = original.getBleedBox();
        page.setSize(original.getWidth(), original.getHeight());
        page.setTrimBox(trim.x, trim.y, trim.width, trim.height);
        page.setBleedBox(bleed.x, bleed.y, bleed.width, bleed.height);
      }
      bytes = await converted.save();
    }
    if (bytes.byteLength > MAX_OUTPUT)
      throw new AuthError(
        413,
        "PRINT_EXPORT_TOO_LARGE",
        "Export fewer certificates in one batch."
      );
    const name = bulk ? "Certificates-Print.pdf" : items[0]!.filename;
    if (psd)
      return {
        ...(await convertPrintPdfToPsd(bytes, name.replace(/\.pdf$/i, ""), bulk)),
        warnings,
      };
    return { name, bytes, mime: "application/pdf", warnings };
  } catch (error) {
    if (error instanceof AuthError) throw error;
    console.error(
      "Certificate print export failed",
      error instanceof Error ? error.name : "Unknown"
    );
    throw new AuthError(
      502,
      "PRINT_CONVERSION_FAILED",
      "The print converter could not complete this export."
    );
  } finally {
    if (temporary)
      await rm(temporary, { recursive: true, force: true }).catch(() => undefined);
  }
}
