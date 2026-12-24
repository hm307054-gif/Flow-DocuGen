import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createApp } from "../server/app.js";
import { token } from "../server/store.js";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { sampleLogo } from "./pdf.js";
const dir = await mkdtemp(join(tmpdir(), "flow-a11y-"));
const server = createServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port;
const { app, close } = await createApp({ DATA_DIR: dir, PUBLIC_URL: url });
server.on("request", app);
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
});
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(9000);
const report = {};
async function scan(name) {
  await page.evaluate(() => document.fonts.ready);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  report[name] = violations.map(({ id, nodes }) => ({
    id,
    targets: nodes.map((n) => n.target),
    example: nodes[0].failureSummary,
  }));
  console.log(
    name,
    violations.map((v) => v.id + " x " + v.nodes.length).join(", ") || "ok",
  );
}
const click = (name) =>
  page.getByRole("button", { name, exact: true }).first().click();
try {
  await page.goto(url);
  await page.getByText("Create your workspace").waitFor();
  await scan("welcome");
  await page.getByLabel("Organization name").fill("A test workspace");
  await page.getByLabel("Email address").fill("team@example.org");
  await page.getByLabel("Password", { exact: true }).fill(token());
  await click("Create workspace");
  await page.getByText("Workspace overview").waitFor();
  await scan("dashboard");
  await click("New document");
  await page.locator('.preview .pdfPage[data-ready="true"]').waitFor();
  await scan("generate");
  await click("Expand preview");
  await click("Zoom in");
  await scan("expanded-pdf");
  await page.keyboard.press("Escape");
  await click("Close");
  await click("Templates");
  await click("New template");
  await scan("template");
  await click("Close");
  await click("Custom");
  await scan("custom");
  await click("New template");
  await scan("personal-editor");
  await page
    .getByLabel("Header logo")
    .setInputFiles({
      name: "mark.png",
      mimeType: "image/png",
      buffer: sampleLogo(),
    });
  await click("Crop and resize");
  await page.locator(".cropDetails summary").click();
  await scan("logo-editor");
  await click("Cancel");
  await click("Close");
  for (const name of ["Documents", "Team", "Security"]) {
    await click(name);
    await scan(name);
  }
  await page.setViewportSize({ width: 360, height: 760 });
  await scan("mobile");
  await page.goto(url + "/verify");
  await scan("verify");
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    "artifacts/accessibility.json",
    JSON.stringify(report, null, 2),
  );
  if (Object.values(report).some((items) => items.length)) process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
  await close();
  await rm(dir, { recursive: true, force: true });
}
