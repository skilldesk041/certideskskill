import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/security/session";
import {
  listMarksheetTemplates,
  manageMarksheetTemplate,
  buildDefaultMarksheetPresets,
  saveMarksheetTemplate,
} from "@/services/template-studio.service";
import { handleApiError, jsonError, jsonOk } from "@/lib/utils/api-response";
import { MARKSHEET_DESIGNS } from "@/lib/pdf/marksheet-document";

const saveSchema = z.object({
  id: z
    .string()
    .regex(/^[\w-]{1,150}$/)
    .optional(),
  design: z
    .string()
    .refine((key) => MARKSHEET_DESIGNS.some(([design]) => key === design))
    .optional(),
  accent: z
    .string()
    .regex(/^#[a-f0-9]{6}$/i)
    .optional(),
  paper: z
    .string()
    .regex(/^#[a-f0-9]{6}$/i)
    .optional(),
  font: z.enum(["serif", "sans"]).optional(),
  rowSpacing: z.number().min(1).max(5).optional(),
  elements: z
    .array(
      z
        .object({
          id: z.string().max(150),
          label: z.string().max(150),
          content: z.string().max(600000),
          type: z.string().max(40),
          xMm: z.number().min(-20).max(297),
          yMm: z.number().min(-20).max(297),
          widthMm: z.number().positive().max(297),
          heightMm: z.number().positive().max(297),
          zIndex: z.number().optional(),
          visible: z.boolean().optional(),
          fontSizePt: z.number().min(5).max(96),
          fontWeight: z.enum(["normal", "bold"]),
          align: z.enum(["left", "center", "right"]),
          colorHex: z.string(),
        })
        .passthrough()
    )
    .max(40)
    .optional(),
  name: z.string().trim().min(2).max(120),
  orientation: z.enum(["portrait", "landscape"]).default("portrait"),
  headerTitle: z.string().trim().min(2).max(160),
  footerNote: z.string().trim().max(300).default(""),
  watermarkText: z.string().trim().max(60).default(""),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  columns: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        widthPercent: z.number().min(5).max(80),
        align: z.enum(["left", "center", "right"]),
      })
    )
    .min(2),
});

export async function GET() {
  try {
    await requireSessionUser("super_admin");
    const templates = await listMarksheetTemplates();
    return jsonOk({ templates });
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
        parsed.error.issues[0]?.message ?? "Invalid marksheet template payload."
      );
    }
    const { id, elements, ...rest } = parsed.data;
    if (elements && JSON.stringify(elements).length > 800000)
      return jsonError(400, "TEMPLATE_TOO_LARGE", "Reduce the uploaded image sizes.");
    const saved = await saveMarksheetTemplate(actor, {
      ...(id ? { id } : {}),
      ...rest,
      ...(elements
        ? {
            elements:
              elements as unknown as import("@/types/templates").CertificateTemplateElement[],
          }
        : {}),
    });
    return jsonOk({ template: saved }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireSessionUser("super_admin");
    const body = await request.json().catch(() => null);
    if (body?.action === "create") {
      const { id: _id, ...base } = buildDefaultMarksheetPresets()[0]!;
      void _id;
      return jsonOk(
        {
          template: await saveMarksheetTemplate(actor, {
            ...base,
            name: "Untitled Marksheet",
            status: "draft",
          }),
        },
        201
      );
    }
    const input = z
      .object({
        id: z.string().regex(/^[\w-]{1,150}$/),
        version: z.number().int().positive(),
        action: z.enum(["publish", "activate", "duplicate", "archive", "delete"]),
      })
      .safeParse(body);
    if (!input.success)
      return jsonError(400, "INVALID_ACTION", "Select a valid template action.");
    const { id, version, action } = input.data;
    return jsonOk({
      template: await manageMarksheetTemplate(actor, id, version, action),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
