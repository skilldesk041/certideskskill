import type { CertificateTemplateRecord } from "@/types/templates";
import { certificateBoxBounds } from "./certificate-geometry";
import { certificateElementOpacity } from "./certificate-print-style";
import { ROYAL_ACADEMIC_KEY } from "./royal-academic";
import {
  hasMissingAcademicData,
  isStudentPhotoFrame,
  resolveApprovedPlaceholders,
  type CertificatePlaceholderValues,
} from "./certificate-placeholders";

export interface CertificateValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateCertificateBeforeExport(params: {
  template: Pick<
    CertificateTemplateRecord,
    "widthMm" | "heightMm" | "orientation" | "elements" | "presetKey"
  >;
  placeholders?: CertificatePlaceholderValues;
  verifyUrl?: string;
}): CertificateValidationResult {
  const { template, placeholders, verifyUrl } = params;
  const errors: string[] = [];
  const warnings: string[] = [];

  const [width, height] = template.orientation === "portrait" ? [210, 297] : [297, 210];
  if (template.presetKey === ROYAL_ACADEMIC_KEY && template.orientation !== "landscape") {
    errors.push("Royal Academic requires A4 landscape.");
  }
  if (template.widthMm !== width || template.heightMm !== height) {
    errors.push(
      `Invalid page dimensions (${template.widthMm}mm × ${template.heightMm}mm). Expected A4 ${template.orientation} (${width}mm × ${height}mm).`
    );
  }

  let hasQr = false;
  for (const el of template.elements) {
    const studentPhoto = isStudentPhotoFrame(el);
    if (el.visible === false || certificateElementOpacity(el.opacity) === 0) continue;
    if (
      !studentPhoto &&
      placeholders &&
      hasMissingAcademicData(el.content, placeholders)
    ) {
      warnings.push(
        `"${el.label}" will be hidden because its result data is unavailable.`
      );
      continue;
    }
    if (el.type === "qr_code") {
      hasQr = true;
      if (Math.min(el.widthMm, el.heightMm) < 22) {
        warnings.push(
          `Verification QR "${el.label}" is smaller than 22 mm. Test it on a printed copy.`
        );
      }
    }

    const bounds = certificateBoxBounds(el);
    const image = studentPhoto || ["image", "seal", "medal"].includes(el.type);
    const clipped =
      bounds.left < -0.15 ||
      bounds.top < -0.15 ||
      bounds.right > template.widthMm + 0.15 ||
      bounds.bottom > template.heightMm + 0.15;
    const outside =
      bounds.right <= 0 ||
      bounds.bottom <= 0 ||
      bounds.left >= width ||
      bounds.top >= height;
    if (el.widthMm <= 0 || el.heightMm <= 0 || outside) {
      errors.push(
        `Element "${el.label}" (${el.xMm}mm, ${el.yMm}mm, ${el.widthMm}×${el.heightMm}mm) extends outside the A4 page boundary.`
      );
    } else if (clipped) {
      warnings.push(
        `${image ? "Image" : "Element"} "${el.label}" will be cropped at the paper edge.`
      );
    } else if (
      bounds.left < 5 ||
      bounds.top < 5 ||
      bounds.right > width - 5 ||
      bounds.bottom > height - 5
    ) {
      warnings.push(`Element "${el.label}" is within 5 mm of the paper edge.`);
    }

    if (placeholders && studentPhoto && !placeholders.student_photo?.trim()) {
      warnings.push(`"${el.label}" is using an empty photo frame.`);
    }
    if (!studentPhoto && (el.type === "text" || el.type === "placeholder")) {
      const approxCharsPerLine = Math.max(
        8,
        Math.floor((el.widthMm * 2.83465) / (el.fontSizePt * 0.48))
      );
      const resolved = placeholders
        ? resolveApprovedPlaceholders(el.content, placeholders)
        : el.content;
      const lines = Math.max(
        1,
        Math.floor((el.heightMm * 2.83465) / (el.fontSizePt * 1.28))
      );
      if (
        !/\{\{\s*(student_name|course_full_name)\s*\}\}/.test(el.content) &&
        resolved.length > approxCharsPerLine * lines
      ) {
        warnings.push(`Text in "${el.label}" may overflow its ${el.widthMm}mm box.`);
      }
    }
  }

  if (!hasQr) {
    warnings.push("No verification QR code element is placed on this template.");
  } else if (placeholders && (!verifyUrl || !verifyUrl.startsWith("http"))) {
    warnings.push(
      "Verification URL is missing or relative; QR code may not resolve externally."
    );
  }

  if (placeholders && !placeholders.student_name?.trim()) {
    warnings.push("Student name is empty.");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
