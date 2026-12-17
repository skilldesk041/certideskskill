import type { CertificateTemplateElement } from "@/types/templates";

type Box = Pick<
  CertificateTemplateElement,
  "xMm" | "yMm" | "widthMm" | "heightMm" | "rotationDeg"
>;
export type ResizeCorner = "nw" | "ne" | "sw" | "se";
type Point = { x: number; y: number };

function rotate({ x, y }: Point, angle: number): Point {
  const radians = (angle * Math.PI) / 180;
  return {
    x: x * Math.cos(radians) - y * Math.sin(radians),
    y: x * Math.sin(radians) + y * Math.cos(radians),
  };
}

export function certificateBoxBounds(box: Box) {
  const centerX = box.xMm + box.widthMm / 2;
  const centerY = box.yMm + box.heightMm / 2;
  const corners = [-1, 1].flatMap((x) =>
    [-1, 1].map((y) =>
      rotate(
        { x: (x * box.widthMm) / 2, y: (y * box.heightMm) / 2 },
        box.rotationDeg ?? 0
      )
    )
  );
  const halfWidth = Math.max(...corners.map(({ x }) => x));
  const halfHeight = Math.max(...corners.map(({ y }) => y));
  return {
    left: centerX - halfWidth,
    right: centerX + halfWidth,
    top: centerY - halfHeight,
    bottom: centerY + halfHeight,
  };
}

export function certificateSelectionBounds(boxes: Box[]) {
  const bounds = boxes.map(certificateBoxBounds);
  return {
    left: Math.min(...bounds.map(({ left }) => left)),
    right: Math.max(...bounds.map(({ right }) => right)),
    top: Math.min(...bounds.map(({ top }) => top)),
    bottom: Math.max(...bounds.map(({ bottom }) => bottom)),
  };
}

export function resizeCertificateBox(
  box: Box,
  corner: ResizeCorner,
  delta: Point,
  keepRatio: boolean,
  page?: { widthMm: number; heightMm: number }
) {
  const sx = corner.endsWith("e") ? 1 : -1;
  const sy = corner.startsWith("s") ? 1 : -1;
  const angle = box.rotationDeg ?? 0;
  const local = rotate(delta, -angle);
  const minMm = 2;
  let widthMm = Math.max(minMm, box.widthMm + sx * local.x);
  let heightMm = Math.max(minMm, box.heightMm + sy * local.y);
  if (keepRatio && box.widthMm > 0 && box.heightMm > 0) {
    const scale = Math.max(
      minMm / box.widthMm,
      minMm / box.heightMm,
      1 +
        (sx * local.x * box.widthMm + sy * local.y * box.heightMm) /
          (box.widthMm ** 2 + box.heightMm ** 2)
    );
    widthMm = box.widthMm * scale;
    heightMm = box.heightMm * scale;
  }
  const centerShift = rotate(
    { x: (sx * (widthMm - box.widthMm)) / 2, y: (sy * (heightMm - box.heightMm)) / 2 },
    angle
  );
  const target = {
    xMm: box.xMm + centerShift.x + (box.widthMm - widthMm) / 2,
    yMm: box.yMm + centerShift.y + (box.heightMm - heightMm) / 2,
    widthMm,
    heightMm,
  };
  if (!page) return target;
  const before = certificateBoxBounds(box);
  if (
    before.left < 0 ||
    before.top < 0 ||
    before.right > page.widthMm ||
    before.bottom > page.heightMm
  ) {
    return target;
  }
  const after = certificateBoxBounds({ ...box, ...target });
  const fraction = Math.min(
    1,
    after.left < 0 ? before.left / (before.left - after.left) : 1,
    after.top < 0 ? before.top / (before.top - after.top) : 1,
    after.right > page.widthMm
      ? (page.widthMm - before.right) / (after.right - before.right)
      : 1,
    after.bottom > page.heightMm
      ? (page.heightMm - before.bottom) / (after.bottom - before.bottom)
      : 1
  );
  const blend = (key: keyof typeof target) =>
    box[key] + (target[key] - box[key]) * fraction;
  return {
    xMm: blend("xMm"),
    yMm: blend("yMm"),
    widthMm: blend("widthMm"),
    heightMm: blend("heightMm"),
  };
}

export function alignCertificateAxis(
  start: number,
  end: number,
  limit: number,
  delta: number,
  guides: number[],
  threshold: number,
  constrain = true
) {
  const minDelta = constrain ? -start : -Infinity;
  const maxDelta = constrain ? limit - end : Infinity;
  const clamped =
    minDelta <= maxDelta ? Math.max(minDelta, Math.min(maxDelta, delta)) : delta;
  let nearest = threshold;
  let snappedDelta = clamped;
  let snappedGuide: number | undefined;
  for (const edge of [start, (start + end) / 2, end]) {
    for (const guide of guides) {
      const candidate = guide - edge;
      const distance = Math.abs(candidate - clamped);
      if (distance < nearest && candidate >= minDelta && candidate <= maxDelta) {
        nearest = distance;
        snappedDelta = candidate;
        snappedGuide = guide;
      }
    }
  }
  return { delta: snappedDelta, guide: snappedGuide };
}
