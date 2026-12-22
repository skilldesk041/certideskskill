import { inflateSync } from "node:zlib";
import { unzipSync } from "fflate";
import { PDFDocument, rgb } from "pdf-lib";
import { expect, it, vi } from "vitest";
import { convertPrintPdfToPsd, supportsPrintPsd } from "@/lib/pdf/print-psd";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/session", () => ({ AuthError: Error }));

it.skipIf(!supportsPrintPsd())(
  "renders real PDF artwork into a 300 DPI RGB PSD",
  async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([72, 36]);
    page.drawRectangle({ x: 0, y: 0, width: 72, height: 36, color: rgb(1, 0, 0) });
    const file = await convertPrintPdfToPsd(await pdf.save(), "Example");
    const bytes = Buffer.from(file.bytes);
    expect(file.name).toBe("Example.psd");
    expect(file.mime).toBe("image/vnd.adobe.photoshop");
    expect(bytes.toString("ascii", 0, 4)).toBe("8BPS");
    expect(bytes.readUInt32BE(14)).toBe(150);
    expect(bytes.readUInt32BE(18)).toBe(300);
    expect(bytes.readUInt32BE(46)).toBe(300 * 65536);
    expect(bytes.readUInt16BE(66)).toBe(2);
    const channels = inflateSync(bytes.subarray(68));
    expect(channels.length).toBe(150 * 300 * 3);
    expect([channels[100], channels[45100], channels[90100]]).toEqual([255, 0, 0]);
  }
);

it.skipIf(!supportsPrintPsd())(
  "puts each printed page in its own PSD inside a ZIP",
  async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([72, 36]);
    pdf.addPage([(210 * 72) / 25.4, (297 * 72) / 25.4]);
    const file = await convertPrintPdfToPsd(await pdf.save(), "Example");
    expect(file.mime).toBe("application/zip");
    const pages = unzipSync(file.bytes);
    expect(Object.keys(pages)).toEqual(["Example-1.psd", "Example-2.psd"]);
    const a4 = Buffer.from(pages["Example-2.psd"]!);
    expect(a4.readUInt32BE(18)).toBe(2480);
    expect(a4.readUInt32BE(14)).toBe(3508);
  }
);
