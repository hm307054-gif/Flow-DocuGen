import { chromium, expect } from "@playwright/test";
import { createApp } from "../server/app.js";
import { token } from "../server/store.js";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { readPDF } from "./pdf.js";
import { TOTP, Secret } from "otpauth";

const dir = await mkdtemp(join(tmpdir(), "flow-workflows-"));
const server = createServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port;
const { app, close } = await createApp({ DATA_DIR: dir, PUBLIC_URL: url });
server.on("request", app);
const channel = process.env.CHROME_CHANNEL || "chrome";
const browser = await chromium.launch({ channel });
const errors = [],
  issues = [];
const page = async () => {
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
};
const admin = await page(),
  guest = await page(),
  publicPage = await page();
const click = (name, p = admin) =>
  p.getByRole("button", { name, exact: true }).first().click();
const fill = (name, v, p = admin) =>
  p.getByLabel(name, { exact: true }).first().fill(v);
const wait = (s, p = admin) =>
  p.getByText(s, { exact: true }).first().waitFor();
const issue = (condition, problem) => {
  if (condition) {
    issues.push(problem);
    console.error("Finding:", problem);
  }
};
const password = token(),
  email = "manager@example.org",
  viewer = "member@example.org";
try {
  await admin.goto(url);
  await fill("Organization name", "Academy");
  await fill("Email address", email);
  await fill("Password", password);
  await click("Create workspace");
  await wait("Workspace overview");
  const sibling = await admin.context().newPage();
  await admin.context().clearCookies({ name: "access" });
  await Promise.all([sibling.goto(url), admin.reload()]);
  await Promise.all([
    wait("Workspace overview", sibling),
    wait("Workspace overview", admin),
  ]);
  await sibling.close();
  await click("Team");
  let invites = 0;
  admin.on("request", (r) => {
    if (r.url() === url + "/api/invites") invites++;
  });
  await click("Invite member");
  await fill("Email", viewer);
  await admin.locator("dialog select").selectOption("viewer");
  await click("Create invite link");
  const link = await admin.locator("dialog input[readonly]").inputValue();
  await click("Copy");
  await wait("Copied");
  await admin.waitForTimeout(350);
  expect(await admin.evaluate(() => navigator.clipboard.readText())).toEqual(
    link,
  );
  issue(invites !== 1, "Copy submits the invitation form again");
  issue(
    await admin.locator("dialog [role=alert]").isVisible(),
    "Copy generated an erroneous alert",
  );
  await click("Close");
  await guest.goto(link);
  await fill("Email address", viewer, guest);
  await fill("Password", password, guest);
  await click("Join workspace", guest);
  await wait("Workspace overview", guest);
  await expect(guest.getByRole("button", { name: "New document" })).toHaveCount(
    0,
  );
  await click("Overview");
  await click("New document");
  await click("Bulk CSV");
  const input = admin.locator('input[accept=".csv"]');
  // Hold the first read until the second selection has finished.
  await admin.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = function () {
      if (this.name !== "slow.csv") return read.call(this);
      File.prototype.text = read;
      return new Promise((resolve) => {
        window.releaseCsv = () => resolve("recipient,course\nOld Student,Math");
      });
    };
  });
  for (const name of ["slow.csv", "new.csv"]) {
    await input.setInputFiles({
      name,
      mimeType: "text/csv",
      buffer: Buffer.from("recipient,course\nNew Student,Science"),
    });
  }
  const preview = admin.locator('.preview .pdfPage[data-ready="true"] canvas');
  await expect(preview).toHaveAccessibleName(/New Student/);
  await admin.evaluate(() => window.releaseCsv());
  await expect(preview).toHaveAccessibleName(/New Student/);
  for (const [csv, msg] of [
    ["wrong,columns\na,b", "Use the exact column"],
    ["recipient,course\nAlex,", "Use 1–25 complete rows"],
    [
      "recipient,course\n" + Array(26).fill("A,B").join("\n"),
      "Use 1–25 complete rows",
    ],
  ]) {
    await input.setInputFiles({
      name: "file.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await expect(admin.getByRole("alert")).toContainText(msg);
    await expect(admin.locator("dialog button.btn")).toBeDisabled();
  }
  await click("Single document");
  await fill("Recipient", "Example Student");
  await fill("Course", "Physics");
  await admin.locator("dialog select").last().selectOption("password");
  await admin.locator("dialog input[type=password]").fill(password);
  await click("Generate PDF");
  const dl = admin.waitForEvent("download", { timeout: 20000 });
  await click("Download");
  const path = await (await dl).path();
  const { qr } = await readPDF(await readFile(path), password);
  await guest.reload();
  await wait("E•••t", guest);
  await expect(guest.getByRole("button", { name: "Download" })).toHaveCount(0);
  await publicPage.goto(qr);
  await wait("Issuance record found", publicPage);
  const picker = publicPage.locator("input[type=file]");
  await picker.setInputFiles(path);
  await wait("Exact match with the issued PDF.", publicPage);
  await fill("Document ID", "other", publicPage);
  issue(
    await publicPage.getByRole("status").isVisible(),
    "A different ID leaves the previous file match visible",
  );
  await publicPage.goto(qr);
  await wait("Issuance record found", publicPage);
  await picker.setInputFiles(path);
  await wait("Exact match with the issued PDF.", publicPage);
  await expect(picker).toHaveValue("");
  await click("Revoke");
  await click("Revoke document");
  await admin.locator("span.revoked").waitFor();
  await picker.setInputFiles(path);
  await expect(publicPage.getByRole("status")).toContainText("revoked");
  issue(
    !(await publicPage.getByRole("status").textContent()).includes("revoked"),
    "File comparison accepts a newly revoked document on an open page",
  );
  await publicPage.reload();
  await wait("Revoked by issuer", publicPage);
  await click("Delete");
  await click("Delete document");
  await wait("No documents yet");
  await publicPage.reload();
  await wait("No issued document found for this ID.", publicPage);
  await click("Team");
  await click("Remove");
  await click("Remove member");
  await expect(admin.getByText(viewer)).toHaveCount(0);
  await guest.reload();
  await wait("Welcome back", guest);
  await click("Security");
  const newPassword = token();
  await click("Change password");
  await fill("Current password", password);
  await fill("New password", newPassword);
  await fill("Confirm password", password);
  const change = admin.locator("dialog button.btn");
  await change.click();
  await wait("The new passwords do not match.");
  await fill("Confirm password", newPassword);
  await change.click();
  await wait("Password changed");
  await click("Set up");
  const secret = await admin.locator("dialog code").innerText();
  const otp = new TOTP({ secret: Secret.fromBase32(secret) });
  await admin.locator("dialog input[name=code]").fill(otp.generate());
  await admin.locator("dialog button.btn").click();
  await wait("Enabled");
  const otherTab = await admin.context().newPage();
  await otherTab.goto(url);
  await click("New document", otherTab);
  await otherTab.getByRole("dialog").waitFor();
  await click("Sign out");
  await wait("Welcome back", otherTab);
  await expect(otherTab.getByRole("dialog")).toHaveCount(0);
  await otherTab.close();
  await fill("Email address", email);
  await fill("Password", newPassword);
  await click("Sign in");
  await fill(
    "Authenticator code",
    otp.generate({ timestamp: Date.now() + 30000 }),
  );
  await click("Sign in");
  await wait("Workspace overview");
  for (const width of [320, 375, 680, 768, 941, 1024, 1280]) {
    await admin.setViewportSize({ width, height: 740 });
    const overflow = await admin.evaluate(
      () => document.body.scrollWidth - window.innerWidth,
    );
    issue(overflow > 0, "Dashboard overflow " + overflow + " at " + width);
  }
  expect(errors).toEqual([]);
  expect(issues).toEqual([]);
  console.log(
    channel,
    "invitation, clipboard, viewer masking, CSV errors, encrypted issuance, stale verification, revocation, permanent delete, removal, MFA and viewport checks passed.",
  );
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
  await close();
  await rm(dir, { recursive: true, force: true });
}
