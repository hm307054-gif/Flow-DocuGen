import PDF, { registerStdFonts } from "pdfkit";
import { toBytes } from "pdfkit/output";
import Helvetica from "pdfkit/standard-fonts/Helvetica";
import HelveticaBold from "pdfkit/standard-fonts/HelveticaBold";
import TimesBold from "pdfkit/standard-fonts/TimesBold";
import TimesItalic from "pdfkit/standard-fonts/TimesItalic";
import { getDocument, GlobalWorkerOptions, PDFWorker } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { drawDocument, pageOptions } from "../renderer/draw.js";

registerStdFonts(Helvetica, HelveticaBold, TimesBold, TimesItalic);
GlobalWorkerOptions.workerSrc = workerUrl;
const worker = PDFWorker.create();

// Signing and password protection add no visible marks. Keep form data local
// while drafting, and use the same page drawing commands as the PDF worker.
export async function renderPreview(input, scale, signal) {
  const pdf = new PDF(pageOptions(input));
  const bytes = toBytes(pdf);
  drawDocument(pdf, input);
  pdf.end();
  const data = await bytes;
  signal.throwIfAborted();
  const task = getDocument({
    data,
    worker,
    useSystemFonts: false,
    disableFontFace: true,
    disableWorkerRendering: true,
    useWasm: false,
    standardFontDataUrl: location.origin + "/standard_fonts/",
  });
  try {
    const doc = await task.promise;
    signal.throwIfAborted();
    const page = await doc.getPage(1);
    signal.throwIfAborted();
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    // Render the complete print page without breaking its vector painting
    // across display frames (particularly noticeable in the seal's fine lines).
    const render = page.render({ canvas, viewport, intent: "print" });
    signal.addEventListener("abort", () => render.cancel(), { once: true });
    await render.promise;
    return canvas;
  } finally {
    await task.destroy();
  }
}
