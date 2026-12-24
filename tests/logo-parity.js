import { chromium, expect } from "@playwright/test";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PNG } from "pngjs";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";
import { kinds, designs } from "../shared.js";
import { capturePage, comparePage, installReader } from "./compare-page.js";

// Asymmetric colors and alpha make flips, lost transparency and unintended
// crop margins detectable even when two images have the same dimensions.
function testImage(width, height) {
  const source = new PNG({ width: 640, height: 220 });
  for (let y = 0; y < source.height; y++)
    for (let x = 0; x < source.width; x++) {
      const inside = x >= 44 && x < 44 + width && y >= 31 && y < 31 + height;
      const color = !inside
        ? [255, 0, 255, 255]
        : x - 44 < width / 3
          ? [255, 64, 0, 255]
          : y - 31 < height / 3
            ? [0, 255, 0, 128]
            : x - 44 > width * 0.8
              ? [0, 0, 0, 0]
              : [0, 64, 255, 255];
      source.data.set(color, 4 * (y * source.width + x));
    }
  return PNG.sync.write(source);
}

async function preview(paper) {
  const img = paper.locator("strong img");
  await expect(img).toBeVisible();
  return img.evaluate(async (el) => {
    await el.decode();
    const sheet = el.closest(".paper").getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return {
      src: el.src,
      box: [rect.x - sheet.x, rect.y - sheet.y, rect.width, rect.height].map(
        (n) => n / sheet.width,
      ),
    };
  });
}

async function downloadLogo(bytes, password) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    password,
    standardFontDataUrl:
      resolve("node_modules/pdfjs-dist/standard_fonts") + "/",
  });
  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(1);
    const page = await pdf.getPage(1);
    const { fnArray, argsArray } = await page.getOperatorList();
    expect(fnArray.filter((op) => op === OPS.paintImageXObject)).toHaveLength(
      1,
    );
    const index = fnArray.indexOf(OPS.paintImageXObject);
    const image = await new Promise((done) =>
      page.objs.get(argsArray[index][0], done),
    );
    // PDFKit places images in a flipped unit rectangle in page coordinates.
    const [width, b, c, negativeHeight, x, bottom] =
      argsArray[fnArray.lastIndexOf(OPS.transform, index)];
    expect([b, c]).toEqual([0, 0]);
    return {
      pageWidth: page.view[2],
      box: [x, bottom + negativeHeight, width, -negativeHeight],
      image,
    };
  } finally {
    await task.destroy();
  }
}

const temp = await mkdtemp(join(tmpdir(), "flow-logo-"));
const server = createServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port;
const { app, close } = await createApp({ DATA_DIR: temp, PUBLIC_URL: url });
server.on("request", app);
let browser;
const report = [];
try {
  await mkdir("artifacts", { recursive: true });
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
    acceptDownloads: true,
  });
  page.setDefaultTimeout(15000);
  await installReader(page);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const fill = (name, value) =>
    page.getByLabel(name, { exact: true }).first().fill(String(value));
  await page.goto(url);
  await fill("Organization name", "Example Studio");
  await fill("Email address", "logos@example.org");
  await fill("Password", randomBytes(18).toString("hex"));
  await click("Create workspace");
  await page.getByText("Workspace overview").waitFor();
  const shapes = [
    [438, 50],
    [132, 132],
    [57, 144],
    [150, 72],
  ];
  const sizes = [25, 65, 100, 130, 80, 110];
  for (const kind of kinds)
    for (const design of designs)
      for (const withText of [false, true]) {
        const i = report.length;
        const name =
          kind + " " + design + " " + (withText ? "with name" : "logo only");
        const [width, height] =
          shapes[(Math.floor(i / 2) + Number(withText)) % shapes.length];
        const size = sizes[(i + Math.floor(i / 6)) % sizes.length];
        const header = withText
          ? ["Flow DocuGen", "École de Design & Technology", "W".repeat(50)][
              Math.floor(i / 2) % 3
            ]
          : "";
        await click("Custom");
        await click("New template");
        await fill("Template name", name);
        await fill("Document heading", name);
        const qrSwitch = page.getByRole("switch", { name: "Show QR code" });
        const showQr = i % 2 === 0;
        await qrSwitch.setChecked(showQr);
        await page.getByRole("combobox", { name: "Layout" }).selectOption(kind);
        await page
          .getByRole("combobox", { name: "Design" })
          .selectOption(design);
        await fill("Body", "For participation in the workshop.");
        await fill("Header text", header);
        const source = testImage(width, height);
        await page.getByLabel("Header logo").setInputFiles({
          name: "sample.png",
          mimeType: "image/png",
          buffer: source,
        });
        await click("Crop and resize");
        await page.locator(".cropDetails summary").click();
        for (const [label, value] of Object.entries({
          Left: 44,
          Top: 31,
          Width: width,
          Height: height,
        }))
          await fill(label, value);
        await page.getByRole("slider").fill(String(size));
        const editor = await preview(page.locator(".headerSample .paper"));
        await click("Apply changes");
        const applied = await capturePage(page);
        await click("Save template");
        await click("Use template " + name);
        await expect(qrSwitch).toBeChecked({ checked: showQr });
        await fill("Recipient", "Alex Morgan");
        const saved = await capturePage(page);
        await page.setViewportSize({ width: 390, height: 844 });
        const mobile = await capturePage(page);
        await page.setViewportSize({ width: 1440, height: 940 });
        const password =
          i % 5 === 4 ? randomBytes(12).toString("hex") : undefined;
        if (password) {
          await page.locator("dialog select").last().selectOption("password");
          await page.locator("dialog input[type=password]").fill(password);
        }
        await click("Generate PDF");
        const row = page.getByRole("row").filter({ hasText: name });
        const download = page.waitForEvent("download");
        await row
          .getByRole("button", { name: "Download", exact: true })
          .click();
        const bytes = await readFile(await (await download).path());
        const different = await comparePage(
          page,
          saved,
          bytes,
          password,
          "custom-" + i,
          showQr,
        );
        const pdf = await downloadLogo(bytes, password);
        const reference = PNG.sync.read(
          Buffer.from(editor.src.split(",")[1], "base64"),
        );
        expect([reference.width, reference.height]).toEqual([width, height]);
        expect([pdf.image.width, pdf.image.height]).toEqual([width, height]);
        const expected = new PNG({ width, height });
        PNG.bitblt(
          PNG.sync.read(source),
          expected,
          44,
          31,
          width,
          height,
          0,
          0,
        );
        // The template editor uses a sample ID and QR, so compare everything
        // above the footer. The saved and mobile previews match the full PDF.
        const headerAndBody = (data) => {
          const png = PNG.sync.read(Buffer.from(data, "base64"));
          return png.data.subarray(0, png.width * (png.height - 280) * 4);
        };
        const samePixels =
          reference.data.equals(expected.data) &&
          headerAndBody(applied).equals(headerAndBody(saved)) &&
          mobile === saved &&
          different === 0 &&
          reference.data.equals(Buffer.from(pdf.image.data));
        const deltas = [editor].map((view) =>
          view.box.map((v, k) => Math.abs(v * pdf.pageWidth - pdf.box[k])),
        );
        const error = Math.max(...deltas.flat());
        report.push({
          name,
          width,
          height,
          size,
          encrypted: !!password,
          samePixels,
          showQr,
          different,
          error,
          deltas,
        });
        console.log(
          name,
          width + "x" + height,
          size + "%",
          "max error",
          error.toFixed(3),
          "pt",
          samePixels ? "pixels match" : "pixels differ",
        );
      }
  expect(report.filter((r) => !r.samePixels || r.error > 0.2)).toHaveLength(0);
} finally {
  await writeFile(
    process.env.CHROME_CHANNEL === "msedge"
      ? "artifacts/logo-parity-msedge.json"
      : "artifacts/logo-parity.json",
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  await new Promise((done) => server.close(done));
  await close();
  await rm(temp, { recursive: true, force: true });
}
