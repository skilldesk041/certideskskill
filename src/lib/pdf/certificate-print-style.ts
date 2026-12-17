import type { CertificateTemplateElement } from "@/types/templates";
import { isStudentPhotoFrame } from "./certificate-placeholders";

export function certificateElementOpacity(opacity: number | undefined): number {
  return typeof opacity === "number" && Number.isFinite(opacity)
    ? Math.min(1, Math.max(0, opacity))
    : 1;
}

export function certificateImageStyle(element: CertificateTemplateElement) {
  const percent = (value: number | undefined) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(100, Math.max(0, value))
      : 50;
  return {
    fit: element.imageFit ?? (isStudentPhotoFrame(element) ? "cover" : "contain"),
    zoom: Number.isFinite(element.imageZoom) ? Math.max(0.01, element.imageZoom ?? 1) : 1,
    x: percent(element.imagePositionX),
    y: percent(element.imagePositionY),
  };
}

const a4Patterns = new Map<number, string>();

export function certificateGuillochePaths(width: number, height: number): string {
  const standardSize =
    (width === 297 && height === 210) || (width === 210 && height === 297);
  const cached = standardSize ? a4Patterns.get(width) : undefined;
  if (cached) return cached;

  const inset = 11.5;
  const paths: string[] = [];
  for (let strand = 0; strand < 6; strand++) {
    const phase = (strand / 6) * Math.PI * 2;
    const direction = strand % 2 ? -1 : 1;
    for (const edge of [0, 1, 2, 3]) {
      const horizontal = edge < 2;
      const length = (horizontal ? width : height) - inset * 2;
      const segments = Math.max(1, Math.ceil(length));
      for (let index = 0; index <= segments; index++) {
        const along = (length * index) / segments;
        const wave = 1.8 * Math.sin(direction * along * 0.41 + phase);
        const edgePosition = inset + 1.8 + wave;
        const x = horizontal
          ? inset + along
          : edge === 2
            ? edgePosition
            : width - edgePosition;
        const y = horizontal
          ? edge === 0
            ? edgePosition
            : height - edgePosition
          : inset + along;
        paths.push(`${index ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`);
      }
    }
  }
  const path = paths.join(" ");
  if (standardSize) a4Patterns.set(width, path);
  return path;
}
