import { MongoMemoryServer } from "mongodb-memory-server-core";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openStore } from "../server/store.js";
import { createApp } from "../server/app.js";
import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { hash, token } from "../server/store.js";
import { readPDF } from "./pdf.js";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
const db = await MongoMemoryServer.create({
  binary: {
    downloadDir: resolve("node_modules/.cache/mongodb-binaries"),
    checkMD5: true,
  },
  instance: { ip: "127.0.0.1" },
});
const dir = await mkdtemp(join(tmpdir(), "flow-mongo-"));
const env = {
  MASTER_KEY: randomBytes(32).toString("base64"),
  MONGO_URL: db.getUri("flow"),
};
try {
  const store = await openStore(dir, env);
  await store.update((s) => s.orgs.push({ name: "Northfield" }));
  await store.update((s) => s.docs.push({ id: "sample" }));
  await store.close();
  const second = await openStore(dir, env);
  assert.equal(second.state.orgs[0].name, "Northfield");
  assert.equal(second.state.docs[0].id, "sample");
  await second.close();
  console.log("MongoDB encrypted save and restart passed");
  let origin, server, close, cookie;
  async function start() {
    server = createServer();
    await new Promise((done) =>
      server.listen(
        origin ? Number(new URL(origin).port) : 0,
        "127.0.0.1",
        done,
      ),
    );
    origin = "http://127.0.0.1:" + server.address().port;
    const api = await createApp({
      ...env,
      DATA_DIR: dir,
      PUBLIC_URL: origin,
      MONGO_URL: db.getUri("flowapp"),
    });
    close = api.close;
    server.on("request", api.app);
  }
  async function stop() {
    await new Promise((done) => server.close(done));
    await close();
  }
  async function call(path, data) {
    const response = await fetch(origin + "/api/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        origin,
        "Content-Type": "application/json",
        cookie: cookie || "",
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    assert.ok(response.ok, path + " " + response.status);
    if (response.headers.getSetCookie().length)
      cookie = response.headers
        .getSetCookie()
        .map((x) => x.split(";")[0])
        .join("; ");
    return response.json();
  }
  try {
    await start();
    await call("register", {
      organization: "Mongo Test",
      email: "mongo@example.org",
      password: token(),
    });
    await call("jobs", {
      template: "certificate",
      rows: [{ recipient: "Test Student", course: "Computing" }],
    });
    let doc;
    for (let i = 0; i < 40 && !doc; i++) {
      await wait(300);
      doc = (await call("workspace")).docs[0];
    }
    assert.ok(doc);
    const link = await call("docs/" + doc.id + "/link", {});
    await stop();
    await start();
    assert.equal((await call("workspace")).docs[0].id, doc.id);
    const bytes = Buffer.from(await (await fetch(link.url)).arrayBuffer());
    assert.equal(hash(bytes), doc.digest);
    assert.equal((await readPDF(bytes)).qr, origin + "/verify/" + doc.id);
    await call("docs/" + doc.id + "/revoke", {});
    assert.equal((await fetch(link.url)).status, 403);
    console.log(
      "Mongo-backed API registration, PDF, durable session, download, QR and revocation passed with local object storage.",
    );
  } finally {
    if (server?.listening) await stop();
  }
} finally {
  await db.stop();
  await rm(dir, { recursive: true, force: true });
}
