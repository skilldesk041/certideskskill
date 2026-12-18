import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  listCertificateTemplates,
  manageCertificateTemplate,
  saveCertificateTemplate,
} from "@/services/template-studio.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import type { CertificatePresetKey, TemplateFontFamily } from "@/types/templates";
import { validateCertificateBeforeExport } from "@/lib/pdf/certificate-validation";
import { revalidatePath } from "next/cache";

const saveSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2).max(120),
  presetKey: z.string().trim().min(1).optional() as unknown as z.ZodType<
    CertificatePresetKey | undefined
  >,
  orientation: z.enum(["landscape", "portrait"]).default("landscape"),
  backgroundColorHex: z.string().default("#FFFFFF"),
  borderColorHex: z.string().default("#D4AF37"),
  accentColorHex: z.string().optional(),
  secondaryColorHex: z.string().optional(),
  showDoubleGoldBorder: z.boolean().optional(),
  showPageBorder: z.boolean().optional(),
  showCornerDecorations: z.boolean().optional(),
  showGuillocheBg: z.boolean().optional(),
  showSealWatermark: z.boolean().optional(),
  watermarkText: z.string().max(60).default(""),
  watermarkOpacity: z.number().min(0).max(1).optional(),
  marginTopMm: z.number().min(0).max(50).optional(),
  marginRightMm: z.number().min(0).max(50).optional(),
  marginBottomMm: z.number().min(0).max(50).optional(),
  marginLeftMm: z.number().min(0).max(50).optional(),
  paddingMm: z.number().min(0).max(50).optional(),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  elements: z.array(
    z.object({
      id: z.string().min(1),
      type: z.enum([
        "text",
        "placeholder",
        "qr_code",
        "divider",
        "image",
        "pill",
        "banner",
        "ribbon",
        "medal",
        "seal",
        "marks_table",
      ]),
      label: z.string(),
      content: z.string(),
      xMm: z.number(),
      yMm: z.number(),
      widthMm: z.number(),
      heightMm: z.number(),
      fontFamily: z.string().trim().min(1) as unknown as z.ZodType<TemplateFontFamily>,
      fontSizePt: z.number().min(5).max(96),
      fontWeight: z.enum(["normal", "bold"]),
      fontStyle: z.enum(["normal", "italic"]).optional(),
      colorHex: z.string(),
      backgroundColorHex: z.string().optional(),
      borderColorHex: z.string().optional(),
      align: z.enum(["left", "center", "right"]),
      zIndex: z.number().optional(),
      locked: z.boolean().optional(),
      visible: z.boolean().optional(),
      rotationDeg: z.number().min(-360).max(360).optional(),
      opacity: z.number().min(0).max(1).optional(),
      borderRadiusPx: z.number().min(0).max(500).optional(),
      imageFit: z.enum(["contain", "cover", "fill"]).optional(),
      imageZoom: z.number().finite().min(0.01).optional(),
      showImageBorder: z.boolean().optional(),
      imagePositionX: z.number().min(0).max(100).optional(),
      imagePositionY: z.number().min(0).max(100).optional(),
    })
  ),
});

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const templates = await listCertificateTemplates();
    return jsonOk({ templates });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const parsed = z
      .object({
        id: z
          .string()
          .min(1)
          .max(150)
          .regex(/^[A-Za-z0-9_-]+$/),
        version: z.number().int().positive(),
        action: z.enum(["duplicate", "publish", "activate", "archive", "delete"]),
      })
      .safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      return jsonError(400, "VALIDATION_ERROR", "Select a valid template and action.");
    const { id, version, action } = parsed.data;
    const template = await manageCertificateTemplate(actor, id, version, action);
    revalidatePath("/su/certificate-templates");
    return jsonOk({ template });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body: unknown = await request.json().catch(() => null);
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid certificate template payload."
      );
    }

    const serializedSize = Buffer.byteLength(JSON.stringify(parsed.data), "utf8");
    if (serializedSize > 900_000) {
      return jsonError(
        400,
        "PAYLOAD_TOO_LARGE",
        "Template payload exceeds 900 KB limit. Please use compressed images or external HTTPS image URLs."
      );
    }

    const sanitizedData = JSON.parse(JSON.stringify(parsed.data)) as typeof parsed.data;
    const { id, ...rest } = sanitizedData;
    const template = {
      ...rest,
      widthMm: rest.orientation === "landscape" ? 297 : 210,
      heightMm: rest.orientation === "landscape" ? 210 : 297,
      elements: rest.elements.map((el) => ({
        ...el,
        locked: el.locked ?? false,
      })),
    };
    if (template.status === "published") {
      const { valid, errors } = validateCertificateBeforeExport({ template });
      if (!valid) return jsonError(400, "PRINT_VALIDATION_FAILED", errors.join(" "));
    }
    const saved = await saveCertificateTemplate(actor, {
      ...(id ? { id } : {}),
      ...template,
    });
    return jsonOk({ template: saved }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
