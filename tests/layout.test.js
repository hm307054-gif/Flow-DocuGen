import test from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { readPDF, sampleLogo } from "./pdf.js";
import { render } from "../renderer/run.js";
import { presets, merge, fields, kinds, samples } from "../shared.js";
import { validateTemplate } from "../server/common.js";
import { token } from "../server/store.js";
const base = {
  ...samples,
  issuer: "Académie de design",
  recipient: "José García",
  course: "Algorithms & Data",
  date: "15 Jun 2026",
  description: "Brand guidelines",
  amount: "EUR 950",
  expiry: "30 Jun 2026",
  scope: "Design services",
  terms: "Within 14 days",
};
test("Built-in catalog covers each category and has unique IDs, fields and sample values", () => {
  assert.equal(new Set(presets.map((t) => t.id)).size, presets.length);
  assert.equal(new Set(presets.map((t) => t.name)).size, presets.length);
  for (const kind of kinds)
    assert.ok(presets.filter((t) => t.kind === kind).length >= 6);
  for (const { id, ...t } of presets) {
    validateTemplate(t);
    for (const f of fields(t)) assert.ok(samples[f], id + " missing " + f);
    assert.ok(!merge(t, base).includes("{{"));
  }
});
for (const t of presets) {
  test(t.name + " can hide the QR and keep the document ID", async () => {
    const id = token(16);
    const pdf = await readPDF(
      await render({
        ...t,
        ...base,
        id,
        url: "https://example.org/verify/" + id,
        body: merge(t, base),
        showQr: false,
      }),
      undefined,
      false,
    );
    assert.equal(pdf.qr, undefined);
    assert.ok(pdf.text.includes(id));
    assert.ok(pdf.text.includes(base.issuer));
  });
  test(t.name + " text, watermark, metadata and readable QR", async () => {
    const id = token(16),
      url = "https://example.org/verify/" + id;
    const pdf = await readPDF(
      await render({
        ...t,
        ...base,
        id,
        url,
        body: merge(t, base),
        watermark: "CONFIDENTIAL",
      }),
    );
    assert.equal(pdf.qr, url);
    for (const value of [
      base.issuer,
      base.recipient,
      t.title,
      id,
      base.date,
      "CONFIDENTIAL",
      ...fields(t).map((k) => base[k]),
    ])
      assert.ok(
        pdf.text.includes(value),
        "Missing " + value + " in " + pdf.text,
      );
    assert.ok(!pdf.info.Author && !pdf.info.Subject);
    assert.equal(pdf.info.Title, "Issued document");
  });
}
test("Logo alone and wide headers fit signed-layout and password documents", async () => {
  const logo = "data:image/png;base64," + sampleLogo().toString("base64");
  for (const [template, header, password] of [
    [presets[0], "", undefined],
    [presets[1], "W".repeat(50), undefined],
    [{ ...presets[2], design: "Ribbon" }, "Design College", "sample-password"],
  ]) {
    const id = token(16),
      url = "https://example.org/verify/" + id;
    const pdf = await readPDF(
      await render({
        ...template,
        ...base,
        body: merge(template, base),
        header,
        logo,
        password,
        id,
        url,
      }),
      password,
    );
    assert.equal(pdf.images, 1);
    assert.equal(pdf.qr, url);
    assert.ok(pdf.text.includes(template.title));
    if (header)
      assert.ok(
        pdf.text.replaceAll(" ", "").includes(header.replaceAll(" ", "")),
      );
    else assert.equal(pdf.text.split(base.issuer).length, 2);
  }
});
test("Logo size changes the printed area and preserves the cropped aspect ratio", async () => {
  const patch = new PNG({ width: 100, height: 50 });
  for (let i = 0; i < patch.data.length; i += 4)
    patch.data.set([0, 255, 255, 255], i);
  const logo =
    "data:image/png;base64," + PNG.sync.write(patch).toString("base64");
  for (const [template, header, logoSize] of [
    [presets[0], "", 25],
    [presets[1], "Studio", 75],
    [{ ...presets[2], design: "Ribbon" }, "", 130],
  ]) {
    const id = token(16),
      url = "https://example.org/verify/" + id;
    const pdf = await readPDF(
      await render({
        ...template,
        ...base,
        body: merge(template, base),
        header,
        logo,
        logoSize,
        id,
        url,
      }),
    );
    const { data, width } = PNG.sync.read(pdf.png);
    const xs = new Set(),
      ys = new Set();
    for (let y = 0; y < 230; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (data[i] < 10 && data[i + 1] > 245 && data[i + 2] > 245) {
          xs.add(x);
          ys.add(y);
        }
      }
    const expectedHeight = (2 * (header ? 48 : 56) * logoSize) / 100;
    assert.ok(
      Math.abs(ys.size - expectedHeight) <= 2,
      "unexpected height " + ys.size,
    );
    assert.ok(
      Math.abs(xs.size - 2 * expectedHeight) <= 2,
      "unexpected width " + xs.size,
    );
    assert.equal(pdf.qr, url);
  }
});
test("Accented text survives large renderer input crossing a UTF-8 chunk boundary", async () => {
  const id = token(16);
  const input = {
    padding: "",
    ...presets[0],
    ...base,
    title: "École de design",
    body: "Évaluation terminée",
    id,
    url: "https://example.org/verify/" + id,
  };
  const prefix = JSON.stringify(input).split(input.title)[0];
  input.padding = " ".repeat(65535 - Buffer.byteLength(prefix));
  const pdf = await readPDF(await render(input));
  assert.ok(pdf.text.includes("École de design"));
  assert.ok(pdf.text.includes("Évaluation terminée"));
});
test("Long names and a wide certificate body fit a single page", async () => {
  const id = token(16),
    url = "https://example.org/verify/" + id;
  const pdf = await readPDF(
    await render({
      ...presets[0],
      ...base,
      recipient: "W".repeat(70),
      body: "W".repeat(290),
      title: "W".repeat(56),
      watermark: "DRAFT",
      id,
      url,
    }),
  );
  assert.equal(pdf.qr, url);
  assert.equal(pdf.text.replace(id, "").match(/W/g).length, 416);
});
test("Missing worker returns an error without silently using the desktop renderer", async () => {
  await assert.rejects(
    render(
      {},
      process.platform === "win32"
        ? "\\\\.\\pipe\\flow-test-" + token()
        : "/tmp/flow-test-" + token(),
    ),
  );
});
