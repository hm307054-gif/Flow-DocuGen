import { chromium, expect } from "@playwright/test";
import { createCanvas } from "@napi-rs/canvas";
import { createApp } from "../server/app.js";
import { mkdir, mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { readPDF, sampleLogo } from "./pdf.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import http from "node:http";

const dir = await mkdtemp(join(tmpdir(), "flow-browser-"));
await mkdir("artifacts", { recursive: true });
const server = http.createServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port;
const { app, close } = await createApp({ DATA_DIR: dir, PUBLIC_URL: url });
server.on("request", app);
let browser, page;
try {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    acceptDownloads: true,
  });
  const errors = [];
  context.on("page", (p) => {
    p.setDefaultTimeout(10000);
    p.on("pageerror", (err) => {
      console.error(err.message);
      errors.push(err.message);
    });
    p.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("401"))
        console.log(msg.text().slice(0, 220));
    });
  });
  page = await context.newPage();
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    if (["templates", "custom-empty", "overview"].includes(name))
      await expect(
        page.locator('.thumb .pdfPage[data-ready="false"]'),
      ).toHaveCount(0);
    if (await page.locator(".preview .pdfPage").count())
      await page
        .locator('.preview .pdfPage[data-ready="true"] canvas')
        .waitFor();
    await page.screenshot({
      path: "artifacts/" + name + ".png",
      fullPage: true,
    });
  };
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const fill = (name, v) =>
    page.getByLabel(name, { exact: true }).first().fill(v);
  const previewLogo = page.getByAltText("Current logo");
  const logoInput = page.getByLabel("Header logo", { exact: true });
  const qrSwitch = page.getByRole("switch", { name: "Show QR code" });
  const cropDialog = page.getByRole("dialog", { name: "Crop and resize logo" });
  const sizeControl = cropDialog.getByRole("slider", { name: "Logo size" });
  const openCrop = async () => {
    await click("Crop and resize");
    await expect(cropDialog.locator("summary")).toBeVisible();
  };
  const uploadLogo = async (format = "png", color) => {
    const mimeType = "image/" + format;
    const before = (await previewLogo.count())
      ? await previewLogo.getAttribute("src")
      : null;
    await logoInput.setInputFiles({
      name: "brand." + format,
      mimeType,
      buffer: sampleLogo(color, mimeType),
    });
    await expect(previewLogo).toHaveAttribute(
      "src",
      /^data:image\/png;base64,/,
    );
    if (before) await expect(previewLogo).not.toHaveAttribute("src", before);
    await expect(
      page.getByRole("button", { name: "Replace logo" }),
    ).toBeEnabled();
  };
  await page.goto(url);
  await page.getByText("Create your workspace").waitFor();
  await snap("welcome");
  const email = "demo@example.org",
    pw = randomBytes(18).toString("hex");
  await fill("Organization name", "Northfield Academy");
  await fill("Email address", email);
  await fill("Password", pw);
  await click("Create workspace");
  await page.getByText("Workspace overview").waitFor();
  await snap("overview");
  await click("Custom");
  await snap("custom-empty");
  await click("Contract");
  await expect(page.getByRole("combobox", { name: "Layout" })).toHaveValue(
    "Contract",
  );
  await click("Close");
  await click("Overview");
  await click("New document");
  await expect(page.getByLabel("Issued by", { exact: true })).toHaveValue(
    "Northfield Academy",
  );
  await fill("Issued by", "Northfield Design School");
  await expect(
    page.getByLabel("Document heading", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Header text", { exact: true })).toHaveValue(
    "Northfield Academy",
  );
  const wide = createCanvas(540, 67);
  const brush = wide.getContext("2d");
  brush.fillStyle = "#19386a";
  brush.fillRect(0, 0, 540, 67);
  await logoInput.setInputFiles({
    name: "wide.png",
    mimeType: "image/png",
    buffer: wide.toBuffer("image/png"),
  });
  const headerPreview = page.getByLabel("Header text", { exact: true });
  const canvas = page.locator('.preview .pdfPage[data-ready="true"] canvas');
  // The solid blue test image is placed above the document heading.
  const logoWidth = () =>
    canvas.evaluate((c) => {
      const { data } = c.getContext("2d").getImageData(0, 70, c.width, 160);
      let widest = 0,
        run = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 25 && data[i + 1] === 56 && data[i + 2] === 106) run++;
        else run = 0;
        widest = Math.max(run, widest);
      }
      return widest;
    });
  await expect(previewLogo).toBeVisible();
  await expect(headerPreview).toHaveValue("");
  await expect(page.getByRole("button", { name: "Logo only" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const singleWidth = await logoWidth();
  await click("Logo and text");
  await expect(headerPreview).toHaveValue("Northfield Academy");
  expect(singleWidth).toBeGreaterThan(2 * (await logoWidth()));
  await click("Logo only");
  await openCrop();
  await expect(cropDialog.locator("summary")).toContainText("540 × 67 px");
  await cropDialog.locator("summary").click();
  await fill("Left", "190");
  await fill("Top", "32");
  await fill("Width", "150");
  await fill("Height", "26");
  await sizeControl.fill("65");
  await click("Apply changes");
  await expect(previewLogo).toHaveJSProperty("naturalWidth", 150);
  await expect(previewLogo).toHaveJSProperty("naturalHeight", 26);
  await openCrop();
  await expect(sizeControl).toHaveValue("65");
  await click("Reset");
  await expect(sizeControl).toHaveValue("100");
  await expect(cropDialog.locator("summary")).toContainText("540 × 67 px");
  await page.keyboard.press("Escape");
  await expect(cropDialog).toHaveCount(0);
  await expect(previewLogo).toHaveJSProperty("naturalWidth", 150);
  await click("Remove logo");
  await expect(headerPreview).toHaveValue("Northfield Academy");
  await fill("Header text", "Northfield Institute");
  await expect(headerPreview).toHaveValue("Northfield Institute");
  await expect(canvas).toHaveAccessibleName(/Certificate of completion/);
  const chooser = page.waitForEvent("filechooser");
  await click("Add logo");
  await (
    await chooser
  ).setFiles({
    name: "large.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(page.getByRole("alert")).toContainText("up to 5 MB");
  await logoInput.setInputFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("bad"),
  });
  await expect(page.getByRole("alert")).toContainText(
    "Could not read this image",
  );
  await uploadLogo();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(headerPreview).toHaveValue("Northfield Institute");
  await click("Logo only");
  await expect(headerPreview).toHaveValue("");
  await click("Logo and text");
  await expect(headerPreview).toHaveValue("Northfield Institute");
  await expect(canvas).toHaveAccessibleName(
    /Issued by Northfield Design School/,
  );
  await fill("Recipient", "Alex Morgan");
  await fill("Course", "Applied Design");
  await snap("issue");
  await click("Generate PDF");
  await page
    .getByRole("button", { name: "Download", exact: true })
    .first()
    .waitFor({ timeout: 20000 });
  const dl = page.waitForEvent("download");
  await click("Download");
  const file = await (await dl).path();
  const { png, qr, text, images } = await readPDF(await readFile(file));
  expect(text).toContain("Certificate of completion");
  expect(text).toContain("Northfield Institute");
  expect(images).toBe(1);
  expect(text).toContain("Issued by Northfield Design School");
  await writeFile("artifacts/certificate.png", png);
  await snap("documents");
  const popup = context.waitForEvent("page");
  await page.getByRole("link", { name: "Verify", exact: true }).first().click();
  const verify = await popup;
  await verify.getByText("Issuance record found").waitFor();
  await verify.getByText("Northfield Design School", { exact: true }).waitFor();
  await verify.getByText("Northfield Academy", { exact: true }).waitFor();
  expect(qr).toBe(verify.url());
  await verify.locator("input[type=file]").setInputFiles(file);
  await verify.getByText("Exact match with the issued PDF.").waitFor();
  await verify.screenshot({
    path: "artifacts/verification.png",
    fullPage: true,
  });
  await verify.locator("input[type=file]").setInputFiles({
    name: "changed.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([await readFile(file), Buffer.from("modified")]),
  });
  await verify.getByText("File does not match the issued PDF.").waitFor();
  await verify.close();
  await click("Templates");
  await expect(page.locator(".tile")).toHaveCount(18);
  for (const category of ["Certificates", "Contracts", "Quotes"]) {
    await click(category + " 6");
    await expect(page.locator(".tile")).toHaveCount(6);
  }
  await snap("templates");
  await fill("Search templates", "unit price");
  await expect(page.locator(".tile")).toHaveCount(1);
  await click("Use template Product supply");
  await click("Bulk CSV");
  const csv = page.waitForEvent("download");
  await page.getByText("Download sample CSV").click();
  const sample = await readFile(await (await csv).path());
  expect(sample.toString()).toContain("unit_price");
  await page.locator('dialog input[accept=".csv"]').setInputFiles({
    name: "supply.csv",
    mimeType: "text/csv",
    buffer: sample,
  });
  await expect(page.locator("dialog button.btn")).toBeEnabled();
  await click("Close");
  await click("Edit as copy");
  await expect(page.locator("dialog .paper")).toHaveClass(/Ribbon/);
  await click("Close");
  await fill("Search templates", "nonexistent");
  await click("Show all templates");
  await click("Custom");
  await click("New template");
  await fill("Template name", "New award");
  await fill("Document heading", "Skills award");
  await fill("Header text", "Center for Learning");
  await uploadLogo("jpeg");
  await fill("Issued by", "Skills Center");
  await expect(qrSwitch).toBeChecked();
  await qrSwitch.uncheck();
  await fill("Body", "For completing ");
  await click("{{course}}");
  await expect(page.getByLabel("Body", { exact: true })).toHaveValue(
    "For completing {{course}}",
  );
  await click("Save template");
  await page.getByText("New award", { exact: true }).waitFor();
  await click("Edit");
  await expect(qrSwitch).not.toBeChecked();
  await qrSwitch.check();
  await expect(page.getByLabel("Header text", { exact: true })).toHaveValue(
    "Center for Learning",
  );
  await expect(previewLogo).toHaveCount(1);
  await uploadLogo("webp", "#086659");
  await openCrop();
  const handle = cropDialog.locator(".ReactCrop__drag-handle.ord-nw");
  const corner = await handle.boundingBox();
  await page.mouse.move(
    corner.x + corner.width / 2,
    corner.y + corner.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(corner.x + 90, corner.y + 90, { steps: 6 });
  await page.mouse.up();
  const selection = cropDialog.locator(".ReactCrop__crop-selection");
  const bounds = await selection.boundingBox();
  expect(bounds.width).toBeLessThan(
    (await cropDialog.getByAltText("Logo to crop").boundingBox()).width - 20,
  );
  await selection.focus();
  await page.keyboard.press("ArrowLeft");
  expect((await selection.boundingBox()).x).toBeLessThan(bounds.x);
  await sizeControl.fill("80");
  const croppedWidth = parseInt(
    await cropDialog.locator("summary span").innerText(),
    10,
  );
  expect(croppedWidth).toBeLessThan(160);
  await snap("crop-editor");
  await click("Apply changes");
  await expect(previewLogo).toHaveJSProperty("naturalWidth", croppedWidth);
  await fill("Header text", "Skills Academy");
  await fill("Template name", "Skills recognition");
  await fill("Issued by", "Training Office");
  await fill("Body", "For outstanding progress in {{course}}.");
  await page.getByRole("combobox", { name: "Design" }).selectOption("Ribbon");
  await click("Green");
  await snap("custom-edit");
  await click("Save changes");
  await page.getByText("Skills recognition", { exact: true }).waitFor();
  await page.reload();
  await click("Custom");
  await expect(page.locator(".tile")).toHaveCount(1);
  await click("Edit");
  await expect(qrSwitch).toBeChecked();
  await expect(page.getByLabel("Body", { exact: true })).toHaveValue(
    "For outstanding progress in {{course}}.",
  );
  await expect(page.locator("dialog .paper")).toHaveClass(/Ribbon/);
  await expect(headerPreview).toHaveValue("Skills Academy");
  await expect(previewLogo).toHaveCount(1);
  await expect(previewLogo).toHaveJSProperty("naturalWidth", croppedWidth);
  await openCrop();
  await expect(sizeControl).toHaveValue("80");
  await sizeControl.fill("125");
  await click("Cancel");
  await openCrop();
  await expect(sizeControl).toHaveValue("80");
  await click("Cancel");
  await click("Close");
  await click("Use template Skills recognition");
  await expect(page.getByLabel("Issued by", { exact: true })).toHaveValue(
    "Training Office",
  );
  await expect(
    page.getByLabel("Document heading", { exact: true }),
  ).toHaveCount(0);
  await expect(canvas).toHaveAccessibleName(/Skills award/);
  await qrSwitch.uncheck();
  await expect(canvas).toHaveAccessibleName(/No QR code/);
  await expect(headerPreview).toHaveValue("Skills Academy");
  await fill("Header text", "");
  await expect(headerPreview).toHaveValue("");
  await expect(previewLogo).toHaveCount(1);
  await click("Remove logo");
  await expect(previewLogo).toHaveCount(0);
  await click("Close");
  await click("Use template Skills recognition");
  await expect(qrSwitch).toBeChecked();
  await expect(previewLogo).toHaveCount(1);
  await expect(headerPreview).toHaveValue("Skills Academy");
  await click("Bulk CSV");
  await page.locator('input[accept=".csv"]').setInputFiles({
    name: "people.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "recipient,course\nAvery Taylor,Illustration\nJordan Smith,Photography",
    ),
  });
  await click("Generate 2 PDFs");
  await expect(
    page.getByRole("button", { name: "Download", exact: true }),
  ).toHaveCount(3, { timeout: 20000 });
  await click("Share link");
  await page.getByText("Share PDF").waitFor();
  await click("Close");
  await click("Revoke");
  await click("Revoke document");
  await page.locator("span.revoked").waitFor();
  await click("Security");
  await page.getByText("Document revoked", { exact: true }).last().waitFor();
  await snap("security");
  await click("Overview");
  await page.setViewportSize({ width: 390, height: 844 });
  await snap("mobile");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await click("Menu");
  await click("Sign out");
  await page.getByText("Welcome back").waitFor();
  await fill("Email address", email);
  await fill("Password", pw);
  await click("Sign in");
  await page.getByText("Workspace overview").waitFor();
  await click("Menu");
  await click("Templates");
  await click("Custom 1");
  await expect(page.locator(".tile")).toHaveCount(1);
  await click("Certificates 7");
  await expect(page.locator(".tile")).toHaveCount(7);
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await click("Use template Internship completion");
  await qrSwitch.focus();
  await page.keyboard.press("Space");
  await expect(qrSwitch).not.toBeChecked();
  await uploadLogo();
  await expect(headerPreview).toHaveValue("");
  await expect(previewLogo).toBeVisible();
  expect(
    await page
      .locator("dialog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await snap("mobile-header");
  await click("Expand preview");
  await click("Zoom in");
  const pageRegion = page.getByRole("region", { name: "Document page" });
  await pageRegion.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(() => pageRegion.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  await click("Fit page");
  await expect(
    pageRegion.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).resolves.toBe(true);
  await page.keyboard.press("Escape");
  await openCrop();
  await sizeControl.fill("130");
  await expect(cropDialog.getByText("130%")).toBeVisible();
  expect(
    await cropDialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await snap("mobile-crop");
  await click("Apply changes");
  for (const [label, value] of Object.entries({
    Recipient: "Test student",
    Role: "Intern",
    Department: "Design",
    "Start date": "1 May 2026",
    "End date": "1 Jun 2026",
    Project: "Portfolio",
  }))
    await fill(label, value);
  await click("Generate PDF");
  await page
    .getByText("Internship certificate", { exact: true })
    .first()
    .waitFor({ timeout: 20000 });
  const noQrDownload = page.waitForEvent("download");
  await click("Download");
  const noQrPath = await (await noQrDownload).path();
  const noQr = await readPDF(await readFile(noQrPath), undefined, false);
  const printedId = noQr.text.match(/\bID ([\w-]{22})/)[1];
  const lookup = await context.newPage();
  await lookup.goto(url + "/verify");
  await lookup.getByLabel("Document ID").fill(printedId);
  await lookup.getByRole("button", { name: "Look up" }).click();
  await lookup.getByText("Issuance record found").waitFor();
  await lookup.locator("input[type=file]").setInputFiles(noQrPath);
  await lookup.getByText("Exact match with the issued PDF.").waitFor();
  await lookup.close();
  expect(errors).toEqual([]);
  console.log(
    "Chrome UI passed: registration, issuance, original + changed PDF, templates, batch CSV, sharing, revocation, session, mobile layout.",
  );
} catch (e) {
  if (page) {
    await page.screenshot({ path: "artifacts/failure.png" });
    console.log((await page.locator("body").innerText()).slice(-600));
  }
  throw e;
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
  await close();
  await rm(dir, { recursive: true, force: true });
}
