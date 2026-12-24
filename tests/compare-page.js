import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { PNG } from "pngjs";
import { writeFile } from "node:fs/promises";

// Load a separate PDF reader only in the test browser. The reference image
// must come from the downloaded, signed/encrypted file, never from form data.
export async function installReader(page) {
  for (const file of ["pdf.mjs", "pdf.worker.min.mjs"]) {
    await page.route("**/test-" + file, (route) =>
      route.fulfill({
        path: resolve("node_modules/pdfjs-dist/build", file),
        contentType: "application/javascript",
      }),
    );
  }
}

export async function capturePage(page, selector = ".preview") {
  const canvas = page.locator(selector + ' .pdfPage[data-ready="true"] canvas');
  await expect(canvas).toBeVisible();
  return canvas.evaluate((c) => {
    const { width, height } = c.getBoundingClientRect();
    if (
      Math.abs(width / height - c.width / c.height) > 0.01 ||
      !c.width ||
      !c.height
    )
      throw Error("Preview stretched");
    if (getComputedStyle(c).opacity !== "1") throw Error("Preview is obscured");
    return c.toDataURL().split(",")[1];
  });
}

export async function comparePage(
  page,
  before,
  bytes,
  password,
  name,
  showQr = true,
) {
  const downloaded = await page.evaluate(
    async ({ data, password, showQr }) => {
      const { getDocument, GlobalWorkerOptions } =
        await import("/test-pdf.mjs");
      GlobalWorkerOptions.workerSrc = "/test-pdf.worker.min.mjs";
      const job = getDocument({
        data: Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0)),
        password,
        useSystemFonts: false,
        disableFontFace: true,
        disableWorkerRendering: true,
        useWasm: false,
        standardFontDataUrl: location.origin + "/standard_fonts/",
      });
      try {
        const doc = await job.promise;
        if (doc.numPages !== 1) throw Error("Unexpected page count");
        const sheet = await doc.getPage(1);
        const viewport = sheet.getViewport({ scale: 2 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await sheet.render({ canvas, viewport, intent: "print" }).promise;
        const text = (await sheet.getTextContent()).items
          .map((x) => x.str)
          .join(" ")
          .replace(/\s+/g, " ");
        if (text.includes("Scan to verify") !== showQr)
          throw Error("Incorrect PDF verification caption");
        if (!/\bID [\w-]{22}/.test(text)) throw Error("No visible document ID");
        return canvas.toDataURL().split(",")[1];
      } finally {
        await job.destroy();
      }
    },
    { data: bytes.toString("base64"), password, showQr },
  );
  const a = Buffer.from(before, "base64"),
    b = Buffer.from(downloaded, "base64");
  const preview = PNG.sync.read(a),
    pdf = PNG.sync.read(b);
  expect([preview.width, preview.height]).toEqual([pdf.width, pdf.height]);
  let different = 0;
  for (let p = 0; p < pdf.data.length; p += 4) {
    if (pdf.data.readUInt32LE(p) !== preview.data.readUInt32LE(p)) different++;
  }
  if (different || /^(certificate|quote|contract)(-no-qr)?$/.test(name)) {
    await writeFile("artifacts/" + name + "-preview.png", a);
    await writeFile("artifacts/" + name + "-download.png", b);
  }
  return different;
}
