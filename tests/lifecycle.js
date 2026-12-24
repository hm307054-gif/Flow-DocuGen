// Optional real-time exercise. Uses a separate disposable installation.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createApp } from "../server/app.js";
import { token, hash } from "../server/store.js";
import { readPDF } from "./pdf.js";
import { createServer } from "node:http";

const dir = await mkdtemp(join(tmpdir(), "flow-soak-"));
let url, server, close;
const jar = new Map();
async function start() {
  server = createServer();
  await new Promise((r) =>
    server.listen(url ? Number(new URL(url).port) : 0, "127.0.0.1", r),
  );
  url = "http://127.0.0.1:" + server.address().port;
  const api = await createApp({ DATA_DIR: dir, PUBLIC_URL: url });
  close = api.close;
  server.on("request", api.app);
}
async function stop() {
  await new Promise((r) => server.close(r));
  await close();
}
async function call(path, body, status = 200) {
  const res = await fetch(url + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      origin: url,
      "Content-Type": "application/json",
      cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(res.status, status, path);
  for (const h of res.headers.getSetCookie()) {
    const [k, v] = h.split(";")[0].split("=");
    jar.set(k, v);
  }
  return res.json();
}
try {
  await start();
  const first = Date.now();
  await call("register", {
    email: "lifecycle@example.org",
    password: token(),
    organization: "Test Academy",
  });
  const rows = Array.from({ length: 25 }, (_, i) => ({
    recipient: "Student " + i,
    course: "Applied design",
  }));
  const { ticket, ids } = await call("preview", {});
  await call("jobs", { template: "certificate", rows, preview: ticket }, 202);
  await stop();
  await start();
  let data = await call("workspace");
  console.log("Restarted with", 25 - data.docs.length, "rows outstanding");
  for (let i = 0; i < 125 && data.docs.length < 25; i++) {
    await wait(1000);
    data = await call("workspace");
  }
  assert.equal(data.jobs[0].failed, 0);
  assert.equal(data.docs.length, 25);
  assert.deepEqual(data.docs.map((doc) => doc.id).reverse(), ids);
  for (const prop of ["recipient", "digest", "id"])
    assert.equal(new Set(data.docs.map((d) => d[prop])).size, 25);
  assert.equal(data.used, 25);
  console.log(
    "25 distinct documents issued with no duplicate charges or missing rows.",
  );
  const links = await Promise.all(
    data.docs.map((d) => call("docs/" + d.id + "/link", {})),
  );
  const files = await Promise.all(
    links.map(async ({ url }, i) => {
      const r = await fetch(url);
      assert.equal(r.status, 200);
      const bytes = Buffer.from(await r.arrayBuffer());
      assert.equal(hash(bytes), data.docs[i].digest);
      return bytes;
    }),
  );
  for (let i = 0; i < files.length; i++)
    assert.equal(
      (await readPDF(files[i])).qr,
      url + "/verify/" + data.docs[i].id,
    );
  console.log(
    "All 25 downloaded PDFs matched their records and QR destinations.",
  );
  assert.equal((await fetch(links[0].url)).status, 200);
  await wait(Math.max(0, links[0].expiry - Date.now() + 400));
  assert.equal((await fetch(links[0].url)).status, 403);
  assert.equal(
    (await fetch((await call("docs/" + data.docs[0].id + "/link", {})).url))
      .status,
    200,
  );
  console.log("Expired link denied after five minutes. New link succeeded.");
  await wait(Math.max(0, first + 605000 - Date.now()));
  await call("workspace", undefined, 401);
  const old = jar.get("refresh");
  await call("refresh", {});
  assert.notEqual(old, jar.get("refresh"));
  assert.equal((await call("workspace")).docs.length, 25);
  console.log(
    "Access expired after ten minutes. Session renewed with all records intact.",
  );
} finally {
  if (server?.listening) await stop();
  await rm(dir, { recursive: true, force: true });
}
