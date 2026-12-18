import "server-only";
import { renderCertificateChromiumPdfBuffer } from "./chromium-certificate-pdf";
import { ROYAL_ACADEMIC_KEY } from "./royal-academic";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  clip,
  concatTransformationMatrix,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import QRCode from "qrcode";
import {
  hasMissingAcademicData,
  isStudentPhotoFrame,
  resolveApprovedPlaceholders,
  type CertificatePlaceholderValues,
} from "./certificate-placeholders";
import {
  certificateElementOpacity,
  certificateGuillochePaths,
  certificateImageStyle,
} from "./certificate-print-style";
import type {
  CertificateTemplateElement,
  CertificateTemplateRecord,
  MarksheetTemplateRecord,
} from "@/types/templates";
import type { StudentMarksheetRecord } from "@/types/academic";

export { resolveApprovedPlaceholders };

const MM_TO_PT = 2.83465;

async function embedCertificateImage(pdf: PDFDocument, source: string) {
  try {
    let bytes: Uint8Array;
    if (source.startsWith("data:image/") && source.includes(",")) {
      bytes = Buffer.from(source.slice(source.indexOf(",") + 1), "base64");
    } else if (/^https?:\/\//i.test(source)) {
      const response = await fetch(source, { signal: AbortSignal.timeout(4000) });
      if (!response.ok) return null;
      bytes = new Uint8Array(await response.arrayBuffer());
    } else {
      return null;
    }
    return await pdf.embedJpg(bytes).catch(() => pdf.embedPng(bytes));
  } catch {
    return null;
  }
}

function drawCertificateImage(
  page: PDFPage,
  image: PDFImage,
  el: CertificateTemplateElement,
  pageHeight: number
) {
  const { fit, x: focusX, y: focusY, zoom } = certificateImageStyle(el);
  const width = el.widthMm * MM_TO_PT;
  const height = el.heightMm * MM_TO_PT;
  const x = el.xMm * MM_TO_PT;
  const y = pageHeight - el.yMm * MM_TO_PT - height;
  const factor =
    fit === "cover"
      ? Math.max(width / image.width, height / image.height)
      : Math.min(width / image.width, height / image.height);
  const imageWidth = (fit === "fill" ? width : image.width * factor) * zoom;
  const imageHeight = (fit === "fill" ? height : image.height * factor) * zoom;
  const angle = -((el.rotationDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(cos, sin, -sin, cos, x + width / 2, y + height / 2),
    rectangle(-width / 2, -height / 2, width, height),
    clip(),
    endPath()
  );
  page.drawImage(image, {
    x: -width / 2 + ((width - imageWidth) * focusX) / 100,
    y: -height / 2 + (height - imageHeight) * (1 - focusY / 100),
    width: imageWidth,
    height: imageHeight,
    opacity: certificateElementOpacity(el.opacity),
  });
  if (el.showImageBorder) {
    page.drawRectangle({
      x: -width / 2,
      y: -height / 2,
      width,
      height,
      borderColor: parseHexColor(el.borderColorHex || "#D4AF37"),
      borderWidth: 1,
      borderOpacity: certificateElementOpacity(el.opacity),
    });
  }
  page.pushOperators(popGraphicsState());
}

function parseHexColor(hex: string) {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return rgb(0.07, 0.09, 0.15);
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

/**
 * Standard PDF fonts (Helvetica, TimesRoman, Courier) only support WinAnsi (Latin-1).
 * Replace common Unicode symbols so pdf-lib never throws an encoding error.
 */
function toWinAnsiSafe(text: string): string {
  return text
    .replace(/★/g, "*")
    .replace(/[•·]/g, "-")
    .replace(/[—–]/g, "-")
    .replace(/₹/g, "Rs.")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

export async function renderCertificatePdfBuffer(params: {
  template: CertificateTemplateRecord;
  placeholders: CertificatePlaceholderValues;
  verifyUrl: string;
}): Promise<Uint8Array> {
  // Primary: Pixel-perfect Chromium HTML/CSS + Vector SVG + Google Fonts PDF
  if (params.template.presetKey === ROYAL_ACADEMIC_KEY) {
    const pdf = await renderCertificateChromiumPdfBuffer(params);
    if (!pdf) throw new Error("The Royal Academic PDF renderer requires Chromium.");
    const document = await PDFDocument.load(pdf);
    if (document.getPageCount() !== 1)
      throw new Error("Royal Academic certificates require a single A4 page.");
    document.getPage(0).setSize(297 * (72 / 25.4), 210 * (72 / 25.4));
    return document.save();
  }
  const chromiumPdf = await renderCertificateChromiumPdfBuffer(params).catch(() => null);
  if (chromiumPdf) {
    return chromiumPdf;
  }

  // Fallback: Vector pdf-lib renderer (used when no Chromium binary is available)
  const { template, placeholders, verifyUrl } = params;
  const pdfDoc = await PDFDocument.create();
  const pageWidthPt = template.widthMm * MM_TO_PT;
  const pageHeightPt = template.heightMm * MM_TO_PT;
  const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);

  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const times = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const timesItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanItalic);
  const timesBoldItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic);
  const courier = await pdfDoc.embedFont(StandardFonts.Courier);

  const navyColor = parseHexColor(template.secondaryColorHex || "#0C2340");
  const goldColor = parseHexColor(
    template.accentColorHex || template.borderColorHex || "#D4AF37"
  );

  // Background & Double Gold Border
  page.drawRectangle({
    x: 0,
    y: 0,
    width: pageWidthPt,
    height: pageHeightPt,
    color: parseHexColor(template.backgroundColorHex),
  });
  if (template.showPageBorder !== false && template.showGuillocheBg !== false) {
    page.drawSvgPath(certificateGuillochePaths(template.widthMm, template.heightMm), {
      x: 0,
      y: pageHeightPt,
      scale: MM_TO_PT,
      borderColor: goldColor,
      borderWidth: 0.16,
      borderOpacity: 0.5,
    });
  }
  if (template.showSealWatermark) {
    for (const radius of [77, 92]) {
      page.drawCircle({
        x: pageWidthPt / 2,
        y: pageHeightPt / 2,
        size: radius,
        borderWidth: 1,
        borderColor: navyColor,
        borderOpacity: 0.12,
      });
    }
  }

  // Sweeping Corner Accents (Top-Right & Bottom-Left)
  if (template.showPageBorder !== false && template.showCornerDecorations !== false) {
    page.drawCircle({
      x: pageWidthPt - 10 * MM_TO_PT,
      y: pageHeightPt - 10 * MM_TO_PT,
      size: 46 * MM_TO_PT,
      color: goldColor,
      opacity: 0.9,
    });
    page.drawCircle({
      x: pageWidthPt - 4 * MM_TO_PT,
      y: pageHeightPt - 4 * MM_TO_PT,
      size: 40 * MM_TO_PT,
      color: navyColor,
    });
    page.drawCircle({
      x: 10 * MM_TO_PT,
      y: 10 * MM_TO_PT,
      size: 46 * MM_TO_PT,
      color: goldColor,
      opacity: 0.9,
    });
    page.drawCircle({
      x: 4 * MM_TO_PT,
      y: 4 * MM_TO_PT,
      size: 40 * MM_TO_PT,
      color: navyColor,
    });
  }

  if (template.showPageBorder !== false) {
    const double = template.showDoubleGoldBorder !== false;
    for (const inset of double ? [8, 10.5] : [8]) {
      page.drawRectangle({
        x: inset * MM_TO_PT,
        y: inset * MM_TO_PT,
        width: pageWidthPt - 2 * inset * MM_TO_PT,
        height: pageHeightPt - 2 * inset * MM_TO_PT,
        borderColor: double ? goldColor : parseHexColor(template.borderColorHex),
        borderWidth: inset === 8 ? 2 : 0.9,
      });
    }
  }

  const watermark = toWinAnsiSafe(
    resolveApprovedPlaceholders(template.watermarkText ?? "", placeholders)
  );
  if (watermark) {
    const size = Math.min(
      38,
      (pageWidthPt * 0.7) / Math.max(1, helveticaBold.widthOfTextAtSize(watermark, 1))
    );
    page.drawText(watermark, {
      x: (pageWidthPt - helveticaBold.widthOfTextAtSize(watermark, size)) / 2,
      y: pageHeightPt * 0.48,
      size,
      font: helveticaBold,
      color: navyColor,
      opacity: template.watermarkOpacity ?? 0.08,
    });
  }

  for (const el of template.elements) {
    const studentPhoto = isStudentPhotoFrame(el);
    const opacity = certificateElementOpacity(el.opacity);
    if (
      el.visible === false ||
      opacity === 0 ||
      (!studentPhoto && hasMissingAcademicData(el.content, placeholders))
    )
      continue;
    const xPt = el.xMm * MM_TO_PT;
    const widthPt = el.widthMm * MM_TO_PT;
    const heightPt = el.heightMm * MM_TO_PT;
    const yPtTop = el.yMm * MM_TO_PT;

    if (el.type === "divider") {
      page.drawLine({
        start: { x: xPt, y: pageHeightPt - yPtTop },
        end: { x: xPt + widthPt, y: pageHeightPt - yPtTop },
        thickness: 1.2,
        color: parseHexColor(el.colorHex),
        opacity,
      });
      continue;
    }

    if (el.type === "qr_code") {
      const qrPng = await QRCode.toBuffer(verifyUrl, {
        width: 300,
        margin: 4,
      });
      const qrImage = await pdfDoc.embedPng(qrPng);
      drawCertificateImage(page, qrImage, el, pageHeightPt);
      continue;
    }

    if (el.type === "medal") {
      const cx = xPt + widthPt / 2;
      const cy = pageHeightPt - yPtTop - widthPt / 2;
      page.drawCircle({
        x: cx,
        y: cy,
        size: (widthPt / 2) * 0.88,
        color: goldColor,
        opacity,
      });
      page.drawCircle({
        x: cx,
        y: cy,
        size: (widthPt / 2) * 0.72,
        color: navyColor,
        opacity,
      });
      page.drawText("CERTIFIED", {
        x: cx - 18,
        y: cy + 2,
        size: 6.5,
        font: helveticaBold,
        color: rgb(1, 1, 1),
        opacity,
      });
      page.drawText("STUDENT", {
        x: cx - 15,
        y: cy - 7,
        size: 6.5,
        font: helveticaBold,
        color: goldColor,
        opacity,
      });
      continue;
    }

    if (el.type === "seal" || el.type === "image" || studentPhoto) {
      const source = studentPhoto
        ? (placeholders.student_photo?.trim() ?? "")
        : resolveApprovedPlaceholders(el.content, placeholders).trim();
      const image = await embedCertificateImage(pdfDoc, source);
      if (image) {
        drawCertificateImage(page, image, el, pageHeightPt);
        continue;
      }
    }

    if (el.type === "seal") {
      const cx = xPt + widthPt / 2;
      const cy = pageHeightPt - yPtTop - heightPt / 2;
      page.drawCircle({
        x: cx,
        y: cy,
        size: (Math.min(widthPt, heightPt) / 2) * 0.9,
        borderColor: navyColor,
        borderWidth: 1.6,
        borderOpacity: opacity,
      });
      page.drawText("VERIFIED SEAL", {
        x: cx - 22,
        y: cy - 3,
        size: 6,
        font: helveticaBold,
        color: navyColor,
        opacity,
      });
      continue;
    }

    if (el.type === "image" || studentPhoto) {
      if (studentPhoto) {
        page.drawRectangle({
          x: xPt,
          y: pageHeightPt - yPtTop - heightPt,
          width: widthPt,
          height: heightPt,
          color: rgb(0.95, 0.96, 0.98),
          opacity,
        });
        page.drawText("PHOTO", {
          x:
            xPt +
            Math.max(1, (widthPt - helveticaBold.widthOfTextAtSize("PHOTO", 6)) / 2),
          y: pageHeightPt - yPtTop - heightPt / 2,
          size: 6,
          font: helveticaBold,
          color: navyColor,
          opacity,
        });
      } else if (
        el.content.includes("signature") ||
        el.content.includes("authorized_signatory")
      ) {
        page.drawLine({
          start: { x: xPt, y: pageHeightPt - yPtTop - heightPt + 2 },
          end: { x: xPt + widthPt, y: pageHeightPt - yPtTop - heightPt + 2 },
          thickness: 0.8,
          color: navyColor,
          opacity,
        });
      }
      continue;
    }

    const resolvedText = toWinAnsiSafe(
      resolveApprovedPlaceholders(el.content, placeholders)
    );
    if (!resolvedText.trim()) continue;

    if (el.type === "banner" || el.type === "ribbon" || el.type === "pill") {
      const bg = parseHexColor(
        el.backgroundColorHex || (el.type === "ribbon" ? "#F5DE83" : "#0C2340")
      );
      page.drawRectangle({
        x: xPt,
        y: pageHeightPt - yPtTop - heightPt,
        width: widthPt,
        height: heightPt,
        color: bg,
        borderColor: el.borderColorHex ? parseHexColor(el.borderColorHex) : goldColor,
        borderWidth: el.type === "banner" ? 1.5 : 0.8,
        opacity,
        borderOpacity: opacity,
      });
    }

    const useSerif =
      el.fontFamily === "TimesRoman" ||
      el.fontFamily === "Cinzel Decorative" ||
      el.fontFamily === "Cormorant Garamond" ||
      el.fontFamily === "Libre Baskerville" ||
      el.fontFamily === "Great Vibes" ||
      el.fontFamily === "Allura";

    const font = useSerif
      ? el.fontFamily === "Great Vibes" || el.fontFamily === "Allura"
        ? timesBoldItalic
        : el.fontStyle === "italic"
          ? el.fontWeight === "bold"
            ? timesBoldItalic
            : timesItalic
          : el.fontWeight === "bold"
            ? timesBold
            : times
      : el.fontFamily === "Courier"
        ? courier
        : el.fontWeight === "bold"
          ? helveticaBold
          : helvetica;

    const fontSize = /\{\{\s*(student_name|course_full_name)\s*\}\}/.test(el.content)
      ? Math.min(
          el.fontSizePt,
          heightPt / 1.28,
          widthPt / Math.max(1, font.widthOfTextAtSize(resolvedText, 1))
        )
      : el.fontSizePt;
    const textWidth = font.widthOfTextAtSize(resolvedText, fontSize);
    const drawX =
      el.align === "center"
        ? xPt + Math.max(0, (widthPt - textWidth) / 2)
        : el.align === "right"
          ? xPt + Math.max(0, widthPt - textWidth)
          : xPt;

    const drawY =
      el.type === "banner" || el.type === "ribbon" || el.type === "pill"
        ? pageHeightPt - yPtTop - (heightPt + fontSize * 0.72) / 2
        : pageHeightPt - yPtTop - (heightPt + fontSize * 0.72) / 2;

    page.drawText(resolvedText, {
      x: drawX,
      y: drawY,
      size: fontSize,
      font,
      color: parseHexColor(el.colorHex),
      opacity,
    });
  }

  return pdfDoc.save();
}

export async function renderBulkCertificatesPdfBuffer(
  items: Array<{
    template: CertificateTemplateRecord;
    placeholders: CertificatePlaceholderValues;
    verifyUrl: string;
  }>
): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const item of items) {
    const singleBytes = await renderCertificatePdfBuffer(item);
    const singleDoc = await PDFDocument.load(singleBytes);
    const copiedPages = await merged.copyPages(singleDoc, singleDoc.getPageIndices());
    for (const p of copiedPages) {
      merged.addPage(p);
    }
  }
  return merged.save();
}

export async function renderMarksheetPdfBuffer(params: {
  template: MarksheetTemplateRecord;
  marksheet: StudentMarksheetRecord;
  instituteName: string;
  verifyUrl: string;
}): Promise<Uint8Array> {
  const { template, marksheet, instituteName, verifyUrl } = params;
  const pdfDoc = await PDFDocument.create();
  const pageWidthPt = (template.orientation === "landscape" ? 297 : 210) * MM_TO_PT;
  const pageHeightPt = (template.orientation === "landscape" ? 210 : 297) * MM_TO_PT;
  const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);

  const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Outer border
  page.drawRectangle({
    x: 12 * MM_TO_PT,
    y: 12 * MM_TO_PT,
    width: pageWidthPt - 24 * MM_TO_PT,
    height: pageHeightPt - 24 * MM_TO_PT,
    borderColor: rgb(0.55, 0.1, 0.1),
    borderWidth: 1.5,
  });

  // Institute Name & MARKSHEET heading
  let cursorY = pageHeightPt - 28 * MM_TO_PT;
  const instWidth = bold.widthOfTextAtSize(instituteName.toUpperCase(), 15);
  page.drawText(instituteName.toUpperCase(), {
    x: (pageWidthPt - instWidth) / 2,
    y: cursorY,
    size: 15,
    font: bold,
    color: rgb(0.08, 0.12, 0.22),
  });
  cursorY -= 20;

  const heading = "MARKSHEET";
  const headingWidth = bold.widthOfTextAtSize(heading, 13);
  page.drawText(heading, {
    x: (pageWidthPt - headingWidth) / 2,
    y: cursorY,
    size: 13,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });
  page.drawLine({
    start: { x: (pageWidthPt - headingWidth) / 2, y: cursorY - 2 },
    end: { x: (pageWidthPt + headingWidth) / 2, y: cursorY - 2 },
    thickness: 1,
    color: rgb(0.1, 0.1, 0.1),
  });
  cursorY -= 22;

  // Student & Exam details (2-column key-value)
  const leftX = 20 * MM_TO_PT;
  const valX = 82 * MM_TO_PT;
  const details: Array<[string, string, boolean?]> = [
    ["Awarded to :", marksheet.studentName.toUpperCase()],
    ["Enrollment No. :", marksheet.studentCode],
    ["Marksheet No. :", marksheet.id],
    ["Course / Exam :", marksheet.examTitle.toUpperCase(), true],
    ["Batch :", marksheet.batchName],
    ["Authorised Study Centre :", instituteName.toUpperCase()],
    ["Marks Obtained :", `${marksheet.totalObtained} OUT OF ${marksheet.totalMax}`],
    ["Percentage Obtained :", `${marksheet.percentage}%`],
    ["Grade Obtained :", `${marksheet.grade} (${marksheet.result})`],
  ];

  for (const [label, value, highlight] of details) {
    page.drawText(label, {
      x: leftX,
      y: cursorY,
      size: 9.5,
      font: regular,
      color: rgb(0.2, 0.2, 0.2),
    });
    page.drawText(value, {
      x: valX,
      y: cursorY,
      size: 9.5,
      font: bold,
      color: highlight ? rgb(0.72, 0.12, 0.12) : rgb(0.08, 0.08, 0.08),
    });
    cursorY -= 15;
  }
  cursorY -= 8;

  // Subjects Table with grouped headers: SUBJECTS OFFERED | FULL MARKS (THEORY, LAB, TOTAL) | MARKS OBTAINED (THEORY, LAB, TOTAL)
  const tableX = 20 * MM_TO_PT;
  const tableW = pageWidthPt - 40 * MM_TO_PT;
  const colWidths = [
    tableW * 0.46, // Subject
    tableW * 0.09, // Full Theory
    tableW * 0.09, // Full Lab
    tableW * 0.09, // Full Total
    tableW * 0.09, // Obt Theory
    tableW * 0.09, // Obt Lab
    tableW * 0.09, // Obt Total
  ];
  const rowH = 17;

  const drawCell = (
    x: number,
    y: number,
    w: number,
    h: number,
    text: string,
    opts?: { bold?: boolean; align?: "left" | "center"; bg?: [number, number, number] }
  ) => {
    if (opts?.bg) {
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: rgb(opts.bg[0], opts.bg[1], opts.bg[2]),
        borderColor: rgb(0.25, 0.25, 0.25),
        borderWidth: 0.7,
      });
    } else {
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        borderColor: rgb(0.25, 0.25, 0.25),
        borderWidth: 0.7,
      });
    }
    const font = opts?.bold ? bold : regular;
    const size = 8;
    const textW = font.widthOfTextAtSize(text, size);
    const tx = opts?.align === "center" ? x + (w - textW) / 2 : x + 5;
    page.drawText(text, {
      x: tx,
      y: y + (h - size) / 2 + 1,
      size,
      font,
      color: rgb(0.08, 0.08, 0.08),
    });
  };

  // Header Row 1
  const fullW = colWidths[1]! + colWidths[2]! + colWidths[3]!;
  const obtW = colWidths[4]! + colWidths[5]! + colWidths[6]!;
  drawCell(tableX, cursorY - rowH, colWidths[0]!, rowH, "SUBJECTS OFFERED", {
    bold: true,
    align: "center",
    bg: [0.94, 0.95, 0.97],
  });
  drawCell(tableX + colWidths[0]!, cursorY - rowH, fullW, rowH, "FULL MARKS", {
    bold: true,
    align: "center",
    bg: [0.94, 0.95, 0.97],
  });
  drawCell(tableX + colWidths[0]! + fullW, cursorY - rowH, obtW, rowH, "MARKS OBTAINED", {
    bold: true,
    align: "center",
    bg: [0.94, 0.95, 0.97],
  });
  cursorY -= rowH;

  // Header Row 2
  const subHeaders = ["", "THEORY", "LAB", "TOTAL", "THEORY", "LAB", "TOTAL"];
  let hx = tableX;
  for (let i = 0; i < subHeaders.length; i++) {
    drawCell(hx, cursorY - rowH, colWidths[i]!, rowH, subHeaders[i]!, {
      bold: true,
      align: "center",
      bg: [0.97, 0.97, 0.99],
    });
    hx += colWidths[i]!;
  }
  cursorY -= rowH;

  // Subject Rows
  for (const entry of marksheet.marks) {
    const maxTheory = Math.round(entry.maxMarks * 0.6);
    const maxLab = entry.maxMarks - maxTheory;
    const obtTheory = Math.round(entry.obtainedMarks * 0.6);
    const obtLab = entry.obtainedMarks - obtTheory;

    const cells = [
      entry.subjectName.toUpperCase(),
      String(maxTheory),
      String(maxLab),
      String(entry.maxMarks),
      String(obtTheory),
      String(obtLab),
      String(entry.obtainedMarks),
    ];
    let rx = tableX;
    for (let i = 0; i < cells.length; i++) {
      drawCell(rx, cursorY - rowH, colWidths[i]!, rowH, cells[i]!, {
        align: i === 0 ? "left" : "center",
      });
      rx += colWidths[i]!;
    }
    cursorY -= rowH;
  }

  // Grading Scale Table (bottom-right)
  cursorY -= 14;
  const gradeTableW = 78 * MM_TO_PT;
  const gradeTableX = pageWidthPt - 20 * MM_TO_PT - gradeTableW;
  const gCols = [gradeTableW * 0.42, gradeTableW * 0.36, gradeTableW * 0.22];
  const gRowH = 14;
  const gradeRows: Array<[string, string, string]> = [
    ["Outstanding", "91-100 %", "AA"],
    ["Excellent", "81-90 %", "A+"],
    ["Very Good", "71-80 %", "A"],
    ["Good", "61-70 %", "B+"],
    ["Satisfactory", "51-60 %", "B"],
    ["Marginal", "41-50 %", "D"],
    ["Fail", "Below 40 %", "X"],
  ];

  // Grading header
  let gx = gradeTableX;
  const gHeaders = ["Performance", "Marks", "Grade"];
  for (let i = 0; i < 3; i++) {
    page.drawRectangle({
      x: gx,
      y: cursorY - gRowH,
      width: gCols[i]!,
      height: gRowH,
      color: rgb(0.08, 0.28, 0.56),
      borderColor: rgb(0.25, 0.25, 0.25),
      borderWidth: 0.6,
    });
    const tw = bold.widthOfTextAtSize(gHeaders[i]!, 7.5);
    page.drawText(gHeaders[i]!, {
      x: gx + (gCols[i]! - tw) / 2,
      y: cursorY - gRowH + 4,
      size: 7.5,
      font: bold,
      color: rgb(1, 1, 1),
    });
    gx += gCols[i]!;
  }
  let gy = cursorY - gRowH;
  for (const row of gradeRows) {
    let cx = gradeTableX;
    for (let i = 0; i < 3; i++) {
      drawCell(cx, gy - gRowH, gCols[i]!, gRowH, row[i]!, { align: "center" });
      cx += gCols[i]!;
    }
    gy -= gRowH;
  }

  // QR Code on bottom-left
  const qrPng = await QRCode.toBuffer(verifyUrl, { width: 180, margin: 1 });
  const qrImg = await pdfDoc.embedPng(qrPng);
  page.drawImage(qrImg, {
    x: leftX,
    y: 42 * MM_TO_PT,
    width: 22 * MM_TO_PT,
    height: 22 * MM_TO_PT,
  });

  // Footer: Controller of Examination | Issue Date | Verify Note
  page.drawText("Controller of Examination", {
    x: leftX,
    y: 22 * MM_TO_PT,
    size: 9,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });

  const issueDateStr = marksheet.createdAt
    ? marksheet.createdAt.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  page.drawText(issueDateStr, {
    x: 84 * MM_TO_PT,
    y: 28 * MM_TO_PT,
    size: 9,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });
  page.drawText("Issue Date", {
    x: 86 * MM_TO_PT,
    y: 22 * MM_TO_PT,
    size: 8.5,
    font: regular,
    color: rgb(0.1, 0.35, 0.75),
  });

  page.drawText(`Note: Verify at ${verifyUrl}`, {
    x: gradeTableX,
    y: 22 * MM_TO_PT,
    size: 7.5,
    font: regular,
    color: rgb(0.1, 0.3, 0.7),
  });

  return pdfDoc.save();
}
