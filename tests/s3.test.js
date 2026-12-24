import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../server/store.js";

test("S3 adapter sends encrypted objects to a local HTTP test double and retrieves and deletes them", async (t) => {
  const obj = new Map();
  const dir = await mkdtemp(join(tmpdir(), "flow-s3-"));
  const svc = createServer(async (r, res) => {
    const key = r.url.split("?")[0];
    const chunks = [];
    for await (const b of r) chunks.push(b);
    if (r.method === "PUT") obj.set(key, Buffer.concat(chunks));
    if (r.method === "DELETE") obj.delete(key);
    res.end(r.method === "GET" ? obj.get(key) : "");
  });
  await new Promise((done) => svc.listen(0, "127.0.0.1", done));
  process.env.AWS_ACCESS_KEY_ID = "test-only";
  process.env.AWS_SECRET_ACCESS_KEY = "test-only";
  const s = await openStore(dir, {
    S3_BUCKET: "private",
    S3_ENDPOINT: "http://127.0.0.1:" + svc.address().port,
  });
  t.after(async () => {
    await s.close();
    svc.close();
    await rm(dir, { recursive: true, force: true });
  });
  const key = "tenant/document.pdf",
    contents = Buffer.from("Original PDF bytes");
  await s.write(key, contents);
  assert.ok(!obj.get("/private/" + key).includes(contents));
  assert.deepEqual(await s.read(key), contents);
  await s.remove(key);
  assert.equal(obj.size, 0);
});
