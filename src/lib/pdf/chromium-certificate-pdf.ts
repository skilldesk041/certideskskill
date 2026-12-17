import fs from "node:fs";
import QRCode from "qrcode";
import { buildCertificateDocumentHtml } from "@/lib/pdf/certificate-html";
import type { CertificatePlaceholderValues } from "@/lib/pdf/certificate-placeholders";
import type { CertificateTemplateRecord } from "@/types/templates";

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

export async function renderCertificateChromiumPdfBuffer(params: {
  template: CertificateTemplateRecord;
  placeholders: CertificatePlaceholderValues;
  verifyUrl: string;
}): Promise<Uint8Array | null> {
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

  const qrDataUrl = await QRCode.toDataURL(params.verifyUrl, {
    width: 480,
    margin: 4,
  });
  const html = buildCertificateDocumentHtml({
    template: params.template,
    placeholders: params.placeholders,
    qrDataUrl,
  });

  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: launchArgs,
    timeout: 8000,
  });

  try {
    const page = await browser.newPage({
      viewport: { width: 1123, height: 794 },
    });
    await page.setContent(html, { waitUntil: "load", timeout: 10000 });
    await page.evaluate(async () => {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
      const imgs = Array.from(document.querySelectorAll("img"));
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.addEventListener("load", () => resolve(), { once: true });
                img.addEventListener("error", () => resolve(), { once: true });
              })
        )
      );
    });

    const pdfBuffer = await page.pdf({
      width: `${params.template.widthMm}mm`,
      height: `${params.template.heightMm}mm`,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: "0mm", right: "0mm", bottom: "0mm", left: "0mm" },
    });
    return new Uint8Array(pdfBuffer);
  } finally {
    await browser.close();
  }
}
