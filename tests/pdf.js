import { createCanvas } from "@napi-rs/canvas";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import jsQR from "jsqr";
import { resolve } from "node:path";
export function sampleLogo(color = "#19386a", format = "image/png") {
  const canvas = createCanvas(192, 192);
  const context = canvas.getContext("2d");
  context.fillStyle = color;
  context.beginPath();
  context.arc(96, 96, 93, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#fff";
  context.beginPath();
  context.moveTo(96, 30);
  context.lineTo(152, 153);
  context.lineTo(96, 117);
  context.lineTo(40, 153);
  context.fill();
  return canvas.toBuffer(format);
}
export async function readPDF(bytes, password, expectQr = true) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    password,
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts") + "/",
    isEvalSupported: false,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages !== 1) throw Error("Unexpected page count");
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      ),
      ctx = canvas.getContext("2d");
    await page.render({ canvasContext: ctx, viewport }).promise;
    const { data, width, height } = ctx.getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const qr = jsQR(data, width, height)?.data;
    if (expectQr && !qr) throw Error("No QR found on PDF");
    if (!expectQr && qr) throw Error("Unexpected QR code on PDF");
    const text = (await page.getTextContent()).items
      .map((x) => x.str)
      .join(" ")
      .replace(/\s+/g, " ");
    if (!expectQr && text.includes("Scan to verify"))
      throw Error("Unexpected QR caption on PDF");
    const { info } = await pdf.getMetadata();
    const { fnArray } = await page.getOperatorList();
    const images = fnArray.filter(
      (n) => n === OPS.paintImageXObject || n === OPS.paintInlineImageXObject,
    ).length;
    return { png: canvas.toBuffer("image/png"), qr, text, info, images };
  } finally {
    await task.destroy();
  }
}
