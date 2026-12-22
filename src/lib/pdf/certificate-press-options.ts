import { z } from "zod";

export const PSD_MAX_PAGES = 12;

export const certificatePressSchema = z.object({
  format: z.enum(["pdf", "corel", "svg", "eps", "psd"]).default("pdf"),
  bleedMm: z.coerce.number().min(0).max(6).default(0),
  safeMarginMm: z.coerce.number().min(0).max(15).default(5),
  cropMarks: z
    .enum(["0", "1"])
    .default("0")
    .transform((value) => value === "1"),
  colorProfile: z.enum(["source-rgb", "cmyk"]).default("source-rgb"),
});

export type CertificatePressOptions = z.infer<typeof certificatePressSchema>;
export type CertificatePrintLayout = Pick<
  CertificatePressOptions,
  "bleedMm" | "cropMarks"
>;

export function printPageGeometry(
  widthMm: number,
  heightMm: number,
  options: CertificatePrintLayout
) {
  const insetMm = options.bleedMm + (options.cropMarks ? 5 : 0);
  return { widthMm: widthMm + insetMm * 2, heightMm: heightMm + insetMm * 2, insetMm };
}
