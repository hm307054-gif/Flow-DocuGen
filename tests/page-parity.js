import { chromium, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";
import { fields, presets, samples } from "../shared.js";
import { sampleLogo } from "./pdf.js";
import { installReader, capturePage, comparePage } from "./compare-page.js";

const temp = await mkdtemp(join(tmpdir(), "flow-pages-"));
const server = createServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port;
const { app, close } = await createApp({ DATA_DIR: temp, PUBLIC_URL: url });
server.on("request", app);
const channel = process.env.CHROME_CHANNEL || "chrome";
const showQr = !process.argv.includes("--no-qr");
const suffix = showQr ? "" : "-no-qr";
let browser;
const report = [];
try {
  await mkdir("artifacts", { recursive: true });
  browser = await chromium.launch({ channel, headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
    acceptDownloads: true,
  });
  page.setDefaultTimeout(18000);
  const errors = [];
  page.on("pageerror", (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401"))
      console.log(msg.text().slice(0, 250));
  });
  await installReader(page);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const fill = (name, value) =>
    page.getByLabel(name, { exact: true }).first().fill(String(value));
  const qrSwitch = page.getByRole("switch", { name: "Show QR code" });
  async function setQr() {
    await expect(qrSwitch).toBeChecked();
    if (!showQr) {
      await qrSwitch.uncheck();
      await expect(qrSwitch).not.toBeChecked();
    }
  }
  async function compare(name, recipient, preview, password) {
    const link = page
      .getByRole("row")
      .filter({ hasText: recipient })
      .getByRole("button", { name: "Download", exact: true });
    const download = page.waitForEvent("download");
    await link.click();
    const pdf = await readFile(await (await download).path());
    const different = await comparePage(
      page,
      preview,
      pdf,
      password,
      name + suffix,
      showQr,
    );
    report.push({ name, encrypted: !!password, showQr, different });
    console.log(name, different, "different pixels");
  }
  await page.goto(url);
  await fill("Organization name", "Example Studio");
  await fill("Email address", "document-test@example.org");
  await fill("Password", randomBytes(18).toString("hex"));
  await click("Create workspace");
  await page.getByText("Workspace overview").waitFor();
  await click("Templates");
  const cards = page.locator(".tile");
  await expect(cards).toHaveCount(presets.length);
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(
      card.locator('.pdfPage[data-ready="true"] canvas'),
    ).toBeVisible();
  }
  await click("Overview");
  for (const [i, t] of presets.entries()) {
    await click("New document");
    await page.locator("dialog select").first().selectOption(t.id);
    await setQr();
    const recipient = "Zoë Taylor " + String(i + 1).padStart(2, "0");
    for (const k of fields(t)) {
      const label = k[0].toUpperCase() + k.slice(1).replaceAll("_", " ");
      let value = k === "recipient" ? recipient : samples[k];
      if (k === "course" || k === "description" || k === "scope")
        value +=
          " — Design, engineering, delivery and documentation for the 2026 programme, with a detailed final review.";
      await fill(label, " " + value + " ");
    }
    if (i % 3 !== 1) {
      await page.getByLabel("Header logo").setInputFiles({
        name: "mark.png",
        mimeType: "image/png",
        buffer: sampleLogo(t.color),
      });
      await expect(page.getByAltText("Current logo")).toBeVisible();
    }
    if (i % 3 !== 2) await fill("Header text", "  École des Arts & Sciences  ");
    await fill("Issued by", "  Training Office  ");
    if (i % 4 !== 3) await fill("Watermark (optional)", "  CONFIDENTIAL  ");
    const password = i % 2 ? randomBytes(12).toString("hex") : undefined;
    if (password) {
      await page.locator("dialog select").last().selectOption("password");
      await page.locator("dialog input[type=password]").fill(password);
    }
    const preview = await capturePage(page);
    if (i < 3) {
      await click("Expand preview");
      await click("Zoom in");
      const expanded = await capturePage(page, ".fullPreview");
      if (expanded !== preview) {
        errors.push(t.id + " expanded preview differs");
        await writeFile(
          "artifacts/" + t.id + "-expanded.png",
          Buffer.from(expanded, "base64"),
        );
      }
      await click("Fit page");
      await page.screenshot({
        path: "artifacts/expanded-" + t.id + suffix + ".png",
      });
      await page.keyboard.press("Escape");
    }
    await click("Generate PDF");
    await compare(t.id, recipient, preview, password);
  }
  await click("New document");
  await page.locator("dialog select").first().selectOption("certificate");
  await click("Bulk CSV");
  await setQr();
  await page.locator('dialog input[accept=".csv"]').setInputFiles({
    name: "batch.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "recipient,course\n First Person , Course A \nSecond Person,Course B\nThird Person,Course C",
    ),
  });
  const batch = [await capturePage(page)];
  await click("Next row");
  batch.push(await capturePage(page));
  await click("Expand preview");
  await page
    .locator(".fullPreview")
    .getByRole("button", { name: "Next row" })
    .click();
  batch.push(await capturePage(page, ".fullPreview"));
  await page.keyboard.press("Escape");
  await click("Previous row");
  expect((await capturePage(page)) === batch[1]).toBe(true);
  await click("Generate 3 PDFs");
  for (const [index, name] of ["First", "Second", "Third"].entries())
    await compare("batch-" + index, name + " Person", batch[index]);
  expect(errors).toEqual([]);
  expect(report.filter((r) => r.different)).toEqual([]);
} finally {
  await writeFile(
    "artifacts/page-parity-" + channel + suffix + ".json",
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  await new Promise((done) => server.close(done));
  await close();
  await rm(temp, { recursive: true, force: true });
}
