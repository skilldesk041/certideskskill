import fs from "node:fs";
import QRCode from "qrcode";
import { buildCertificateDocumentHtml } from "@/lib/pdf/certificate-html";
import type { CertificatePlaceholderValues } from "@/lib/pdf/certificate-placeholders";
import type { CertificateTemplateRecord } from "@/types/templates";
import {
  printPageGeometry,
  type CertificatePrintLayout,
} from "./certificate-press-options";
import { AuthError } from "@/lib/security/session";

type ChromiumCertificateItem = {
  template: CertificateTemplateRecord;
  placeholders: CertificatePlaceholderValues;
  verifyUrl: string;
};

function findChromiumExecutable(): string | undefined {
  const candidates = [
    process.env.CHROMIUM_EXECUTABLE_PATH?.trim(),
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim(),
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  return candidates.find((p): p is string => Boolean(p && fs.existsSync(p)));
}

export async function renderCertificateChromiumPdfBuffer(
  params: ChromiumCertificateItem
): Promise<Uint8Array | null> {
  return (await renderCertificateChromiumBatch([params]))?.[0] ?? null;
}

export async function renderCertificateChromiumBatch(
  items: ChromiumCertificateItem[],
  press?: CertificatePrintLayout
): Promise<Uint8Array[] | null> {
  const browser = await launchPrintChromium();
  if (!browser) return null;

  try {
    const page = await browser.newPage({
      viewport: { width: 1123, height: 794 },
    });
    const vectorUrls = new Set<string>();
    if (press)
      page.on("response", (response) => {
        if (response.headers()["content-type"]?.toLowerCase().includes("image/svg+xml"))
          vectorUrls.add(response.url());
      });
    const outputs: Uint8Array[] = [];
    for (const params of items) {
      vectorUrls.clear();
      const qrSvg = await QRCode.toString(params.verifyUrl, { type: "svg", margin: 4 });
      const qrDataUrl = `data:image/svg+xml;base64,${Buffer.from(qrSvg).toString("base64")}`;
      const html = buildCertificateDocumentHtml({
        ...params,
        qrDataUrl,
        printLayout: press,
      });
      await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 10000 });
      await page.evaluate(async () => {
        await Promise.race([
          Promise.all([
            document.fonts.ready,
            ...Array.from(document.images, (image) =>
              image.decode().catch(() => undefined)
            ),
          ]),
          new Promise((resolve) => setTimeout(resolve, 5000)),
        ]);
      });
      if (press) {
        const insufficient = await page.evaluate(
          (urls) =>
            Array.from(document.images).flatMap((img) => {
              if (!img.clientWidth || !img.clientHeight) return [];
              const name = img.alt || "Image";
              if (!img.complete || !img.naturalWidth)
                return [`${name}: image unavailable`];
              if (
                img.currentSrc.startsWith("data:image/svg+xml") ||
                urls.includes(img.currentSrc)
              )
                return [];
              const scaleX = img.clientWidth / img.naturalWidth;
              const scaleY = img.clientHeight / img.naturalHeight;
              const fit = getComputedStyle(img).objectFit;
              const ratio =
                fit === "contain" ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);
              const dpi = Math.floor(96 / ratio);
              return dpi < 300 ? [`${name}: ${dpi} DPI`] : [];
            }),
          [...vectorUrls]
        );
        if (insufficient.length)
          throw new AuthError(
            422,
            "PRINT_IMAGE_RESOLUTION",
            `Supply images at 300 DPI or higher at their placed size. ${insufficient.join("; ")}.`
          );
      }
      const geometry = press
        ? printPageGeometry(params.template.widthMm, params.template.heightMm, press)
        : params.template;
      const pdfBuffer = await page.pdf({
        width: `${geometry.widthMm}mm`,
        height: `${geometry.heightMm}mm`,
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: "0mm", right: "0mm", bottom: "0mm", left: "0mm" },
      });
      outputs.push(new Uint8Array(pdfBuffer));
    }
    return outputs;
  } finally {
    await browser.close();
  }
}

export async function launchPrintChromium() {
  let executablePath = findChromiumExecutable();
  let launchArgs = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
  ];

  if (!executablePath && process.platform === "linux") {
    try {
      const sparticuz = (await import("@sparticuz/chromium")).default;
      executablePath = await sparticuz.executablePath();
      launchArgs = [...sparticuz.args, "--no-sandbox", "--disable-setuid-sandbox"];
    } catch {
      return null;
    }
  }

  if (!executablePath) {
    return null;
  }

  const { chromium } = await import("playwright-core");
  return chromium.launch({
    executablePath,
    headless: true,
    args: launchArgs,
    timeout: 8000,
  });
}
