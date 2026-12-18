import { z } from "zod";

export const CERTIFICATE_ASSET_LIMIT = 150_000;

const text = (limit: number) => z.string().trim().max(limit).optional();
const asset = z
  .string()
  .max(CERTIFICATE_ASSET_LIMIT)
  .regex(/^(?:data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2})?$/)
  .optional();

export const certificateBrandingSchema = z
  .object({
    title: text(90),
    subtitle: text(120),
    statement: text(600),
    footerTagline: text(120),
    website: z
      .string()
      .trim()
      .max(160)
      .refine((value) => {
        if (!value) return true;
        try {
          return new URL(value).protocol === "https:";
        } catch {
          return false;
        }
      }, "Enter an HTTPS website URL.")
      .optional(),
    udyamNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        /^(?:UDYAM-[A-Z]{2}-\d{2}-\d{7})?$/,
        "Enter a valid Udyam registration number."
      )
      .optional(),
    registrationNumber: text(65),
    isoDetails: text(95),
    isoVerified: z.boolean().optional(),
    directorName: text(80),
    directorTitle: text(65),
    logo: asset,
    directorSignature: asset,
    authorizedSignature: asset,
    primaryColor: z
      .string()
      .regex(/^#[a-f\d]{6}$/i)
      .optional(),
    secondaryColor: z
      .string()
      .regex(/^#[a-f\d]{6}$/i)
      .optional(),
    backgroundPattern: z.boolean().optional(),
    border: z.enum(["ornate", "simple", "none"]).optional(),
    showPhoto: z.boolean().optional(),
    showBadge: z.boolean().optional(),
    showAcademic: z.boolean().optional(),
    showRegistration: z.boolean().optional(),
    showQr: z.boolean().optional(),
  })
  .refine((branding) => !branding.isoVerified || Boolean(branding.isoDetails), {
    path: ["isoDetails"],
    message: "Enter the verified ISO certification details.",
  });

export type CertificateBranding = z.infer<typeof certificateBrandingSchema>;
