import "server-only";
import { deflateSync } from "node:zlib";
import { zipSync } from "fflate";
import { AuthError } from "@/lib/security/session";
import { PSD_MAX_PAGES } from "./certificate-press-options";

const DPI = 300;
const MAX_BYTES = 4 * 1024 * 1024;

export const supportsPrintPsd = () => Number(process.versions.node.split(".")[0]) >= 22;

/** Photoshop PSD v1, flattened 8-bit RGB with ZIP-compressed planar channels. */
function encodePsd(width: number, height: number, rgba: Uint8Array) {
  const pixels = width * height;
  const channels = Buffer.allocUnsafe(pixels * 3);
  for (let index = 0; index < pixels; index++) {
    channels[index] = rgba[index * 4]!;
    channels[pixels + index] = rgba[index * 4 + 1]!;
    channels[pixels * 2 + index] = rgba[index * 4 + 2]!;
  }
  const header = Buffer.alloc(26);
  header.write("8BPS");
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(3, 12);
  header.writeUInt32BE(height, 14);
  header.writeUInt32BE(width, 18);
  header.writeUInt16BE(8, 22);
  header.writeUInt16BE(3, 24);

  // Image resource 1005 stores horizontal and vertical resolution in 16.16 fixed point.
  const resolution = Buffer.alloc(28);
  resolution.write("8BIM");
  resolution.writeUInt16BE(1005, 4);
  resolution.writeUInt32BE(16, 8);
  for (const offset of [12, 20]) {
    resolution.writeUInt32BE(DPI * 65536, offset);
    resolution.writeUInt16BE(1, offset + 4); // Pixels per inch.
    resolution.writeUInt16BE(1, offset + 6); // Inches.
  }
  const sectionLengths = Buffer.alloc(8);
  sectionLengths.writeUInt32BE(resolution.length, 4);
  // Empty layer/mask section followed by compression type 2 (ZIP).
  return Buffer.concat([
    header,
    sectionLengths,
    resolution,
    Buffer.from([0, 0, 0, 0, 0, 2]),
    deflateSync(channels),
  ]);
}

export async function convertPrintPdfToPsd(
  source: Uint8Array,
  title: string,
  bulk = false
) {
  if (!supportsPrintPsd())
    throw new AuthError(
      503,
      "PSD_EXPORT_UNAVAILABLE",
      "PSD export requires Node.js 22 or later."
    );
  const { PDFiumLibrary } = await import("@hyzyla/pdfium");
  const library = await PDFiumLibrary.init();
  try {
    const document = await library.loadDocument(source);
    try {
      const count = document.getPageCount();
      if (!count || count > PSD_MAX_PAGES)
        throw new AuthError(
          413,
          "PSD_EXPORT_TOO_LARGE",
          "Export up to 12 print pages per PSD batch."
        );
      const stem =
        title
          .replace(/[^a-zA-Z0-9_-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 100) || "Print";
      const files: Record<string, Uint8Array> = Object.create(null);
      let size = 0;
      let index = 0;
      for (const page of document.pages()) {
        try {
          const name = stem + (count > 1 ? "-" + ++index : "") + ".psd";
          const { originalWidth, originalHeight } = page.getOriginalSize();
          const bitmap = await page.render({
            width: Math.round((originalWidth * DPI) / 72),
            height: Math.round((originalHeight * DPI) / 72),
            colorSpace: "RGBA",
            transparent: false,
          });
          const bytes = encodePsd(bitmap.width, bitmap.height, bitmap.data);
          size += bytes.byteLength;
          if (size + count * 1024 > MAX_BYTES)
            throw new AuthError(
              413,
              "PSD_EXPORT_TOO_LARGE",
              "Export fewer pages, or use the print PDF for this design."
            );
          files[name] = bytes;
        } finally {
          page.close();
        }
      }
      if (count > 1 || bulk)
        return {
          name: stem + "-PSD.zip",
          mime: "application/zip",
          bytes: zipSync(files, { level: 0 }),
        };
      const [name, bytes] = Object.entries(files)[0]!;
      return { name, mime: "image/vnd.adobe.photoshop", bytes };
    } finally {
      document.destroy();
    }
  } finally {
    library.destroy();
  }
}
