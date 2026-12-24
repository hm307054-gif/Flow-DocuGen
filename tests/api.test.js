import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { TOTP, Secret } from "otpauth";
import { createApp, enforceQuota } from "../server/app.js";
import { presets } from "../shared.js";
import { validateTemplate } from "../server/common.js";
import { openStore } from "../server/store.js";
import { readPDF } from "./pdf.js";
import { createCanvas } from "@napi-rs/canvas";

const origin = "http://localhost:4120";
const password = randomBytes(16).toString("hex");
const tmp = () => mkdtemp(join(tmpdir(), "flow-test-"));
const remove = (dir) => rm(dir, { recursive: true, force: true });
function client(url) {
  const jar = new Map();
  async function request(
    path,
    body,
    expected = 200,
    method = body ? "POST" : "GET",
    from = origin,
  ) {
    const res = await fetch(url + path, {
      method,
      headers: {
        origin: from,
        "Content-Type": "application/json",
        cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    assert.equal(
      res.status,
      expected,
      path + " " + JSON.stringify(data).slice(0, 200),
    );
    for (const h of res.headers.getSetCookie()) {
      assert.match(h, /HttpOnly/);
      assert.match(h, /SameSite=Strict/);
      const [k, v] = h.split(";")[0].split("=");
      jar.set(k, v);
    }
    return data;
  }
  request.jar = jar;
  return request;
}
async function fixture(t) {
  const dir = await tmp();
  const { app, close } = await createApp({ DATA_DIR: dir });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const url = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise((done) => server.close(done));
    await close();
    await remove(dir);
  });
  return { dir, url, api: client(url) };
}
const register = (c, email = "a@example.org") =>
  c("/api/register", { organization: "Atlas School", email, password });
const row = { recipient: "Ada Lovelace", course: "Computing" };
test("Preview IDs are private, single-use and only issued with a valid job", async (t) => {
  const { api, url } = await fixture(t);
  await register(api);
  const other = client(url);
  await register(other, "other@example.org");
  const { ticket, ids, origin: base } = await api("/api/preview", {});
  assert.equal(base, origin);
  assert.equal(new Set(ids).size, 25);
  assert.ok(ids.every((id) => /^[\w-]{22}$/.test(id)));
  const job = {
    template: presets[0].id,
    rows: [row, { ...row, recipient: "Charles Babbage" }],
    preview: ticket,
  };
  await other("/api/jobs", job, 412);
  await api(
    "/api/jobs",
    {
      ...job,
      preview: ticket.slice(0, -1) + (ticket.endsWith("z") ? "a" : "z"),
    },
    412,
  );
  await api(
    "/api/jobs",
    { ...job, rows: [{ recipient: "missing field" }] },
    400,
  );
  await api("/api/public/" + ids[0], undefined, 404);
  assert.equal((await api("/api/workspace")).used, 0);
  await api("/api/jobs", job, 202);
  await api("/api/jobs", job, 412);
  const w = await finish(api);
  assert.equal(w.used, 2);
  assert.deepEqual(w.docs.map((d) => d.id).reverse(), ids.slice(0, 2));
  await api("/api/public/" + ids[2], undefined, 404);
});
test("QR choice persists on templates, supports one-off overrides and preserves manual verification", async (t) => {
  const { api, url } = await fixture(t);
  await register(api);
  const { id, ...base } = presets[0];
  const saved = await api("/api/templates", { ...base, showQr: false }, 201);
  assert.equal(saved.showQr, false);
  await api("/api/templates", { ...base, showQr: "false" }, 400);
  const job = { template: saved.id, rows: [row] };
  await api("/api/jobs", { ...job, showQr: 0 }, 400);
  await api("/api/jobs", job, 202);
  await api("/api/jobs", { ...job, showQr: true }, 202);
  await api(
    "/api/jobs",
    { ...job, template: id, showQr: false, password },
    202,
  );
  const w = await finish(api);
  assert.equal(w.docs.length, 3);
  assert.equal(w.templates.find((x) => x.id === saved.id).showQr, false);
  for (const [i, d] of w.docs.entries()) {
    const link = await api("/api/docs/" + d.id + "/link", {});
    const bytes = Buffer.from(
      await (await fetch(url + new URL(link.url).pathname)).arrayBuffer(),
    );
    const pdf = await readPDF(bytes, i === 0 ? password : undefined, i === 1);
    assert.equal(pdf.qr, i === 1 ? origin + "/verify/" + d.id : undefined);
    assert.ok(pdf.text.includes(d.id));
    const record = await client(url)("/api/public/" + d.id);
    assert.equal(
      record.digest,
      createHash("sha256").update(bytes).digest("hex"),
    );
  }
});
test("Saved header and logo, batch overrides, fixed titles and independent issuer records", async (t) => {
  const { api, url } = await fixture(t);
  await register(api);
  const { id, ...base } = presets[0];
  const logo = createCanvas(100, 60);
  logo.getContext("2d").fillRect(10, 10, 80, 40);
  const settings = {
    ...base,
    title: "Summer award",
    header: "Atlas Institute",
    logo: logo.toDataURL("image/png"),
    logoSize: 70,
    issuer: "Engineering Faculty",
    body: "Presented by {{issuer}} for {{course}}.",
  };
  const draft = await api("/api/templates", settings, 201);
  assert.equal(draft.logoSize, 70);
  await api("/api/templates", { ...settings, logoSize: 131 }, 400);
  const job = { template: draft.id, rows: [row] };
  for (const invalid of [
    { title: "One-off title" },
    { issuer: "   " },
    { header: "A".repeat(51) },
    { issuer: "A".repeat(51) },
    { issuer: "{{recipient}}" },
    { header: "<invalid>" },
    { logoSize: 24 },
    { logoSize: 131 },
    { logoSize: 79.25 },
    { logoSize: "80" },
    { logo: "https://example.org/logo.png" },
    { logo: "data:image/png;base64,AAAA" },
    { logo: "data:image/svg+xml;base64,AAAA" },
    { logo: createCanvas(513, 1).toDataURL("image/png") },
    { logo: createCanvas(2, 161).toDataURL("image/png") },
    { logo: "data:image/png;base64," + "A".repeat(65536) },
  ]) {
    await api("/api/jobs", { ...job, ...invalid }, 400);
  }
  await api("/api/jobs", job, 202);
  await api(
    "/api/jobs",
    {
      ...job,
      header: "Visiting Scholars",
      logo: null,
      issuer: "Guest Faculty",
      rows: [row, { ...row, recipient: "Grace Hopper" }],
    },
    202,
  );
  const w = await finish(api);
  assert.equal(w.docs.length, 3);
  assert.equal(w.organization, "Atlas School");
  assert.equal(
    w.templates.find((t) => t.id === draft.id).header,
    settings.header,
  );
  assert.ok(draft.logo.startsWith("data:image/png;base64,"));
  assert.equal(w.templates.find((t) => t.id === draft.id).logoSize, 70);
  assert.equal(
    w.templates.find((t) => t.id === draft.id).issuer,
    settings.issuer,
  );
  await api(
    "/api/templates/" + draft.id,
    { ...settings, version: 1, title: "Autumn award", issuer: "New Faculty" },
    200,
    "PUT",
  );
  for (const [i, d] of w.docs.entries()) {
    const expected = i < 2 ? "Guest Faculty" : settings.issuer;
    assert.equal(d.title, settings.title);
    const record = await api("/api/public/" + d.id);
    assert.equal(record.issuer, expected);
    assert.ok(
      !("header" in record) && !("logo" in record) && !("logoSize" in record),
    );
    assert.equal(record.workspace, w.organization);
    const link = await api("/api/docs/" + d.id + "/link", {});
    const pdf = await readPDF(
      Buffer.from(
        await (await fetch(url + new URL(link.url).pathname)).arrayBuffer(),
      ),
    );
    assert.ok(pdf.text.includes(d.title));
    assert.ok(pdf.text.includes(i < 2 ? "Visiting Scholars" : settings.header));
    assert.equal(pdf.images, i < 2 ? 0 : 1);
    assert.ok(pdf.text.includes("Presented by " + expected));
    assert.ok(pdf.text.includes("Issued by " + expected));
  }
});
test("Personal templates persist, support edits, protect concurrent changes and stay private from workspace admins", async (t) => {
  const { api, url } = await fixture(t);
  await register(api);
  const issuer = client(url),
    email = "personal@example.org";
  const { invite } = await api("/api/invites", { email, role: "issuer" });
  await issuer("/api/register", { invite, email, password });
  const { id: base, ...original } = presets[0];
  const input = {
    ...original,
    name: "Personal draft",
    body: "My own text for {{course}}.",
  };
  const saved = await issuer("/api/templates", input, 201);
  const path = "/api/templates/" + saved.id;
  assert.equal(saved.owner, (await issuer("/api/workspace")).user.id);
  const edit = {
    ...input,
    version: 1,
    name: "Updated award",
    title: "Updated certificate",
    design: "Ribbon",
    body: "Congratulations on {{course}}!",
  };
  const job = { template: saved.id, rows: [row], templateVersion: 1 };
  await api(path, edit, 404, "PUT");
  await api(path, {}, 404, "DELETE");
  await api("/api/jobs", job, 404);
  await issuer("/api/templates/" + base, edit, 403, "PUT");
  await issuer(path, { ...edit, body: "{{invalid.field}}" }, 400, "PUT");
  await issuer("/api/jobs", job, 202);
  const updated = await issuer(path, edit, 200, "PUT");
  assert.equal(updated.version, 2);
  assert.equal(updated.id, saved.id);
  await issuer(path, edit, 409, "PUT");
  await issuer("/api/jobs", job, 409);
  await issuer("/api/logout", {});
  await issuer("/api/login", { email, password });
  const mine = (await issuer("/api/workspace")).templates.filter(
    (t) => t.id === saved.id,
  );
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0], updated);
  await issuer("/api/jobs", { ...job, templateVersion: 2 }, 202);
  const result = await finish(issuer);
  assert.deepEqual(
    result.docs.map((d) => d.title),
    [edit.title, original.title],
  );
  const other = JSON.stringify(await api("/api/workspace"));
  for (const hidden of [saved.id, saved.name, edit.name, edit.body])
    assert.ok(!other.includes(hidden));
  const team = await issuer(
    "/api/templates",
    { ...original, visibility: "workspace" },
    201,
  );
  assert.ok(
    (await api("/api/workspace")).templates.some((t) => t.id === team.id),
  );
  await issuer(path, {}, 200, "DELETE");
  await issuer("/api/jobs", job, 404);
  assert.equal((await issuer("/api/workspace")).docs.length, 2);
});
test("Invalid configuration fails before creating private data in web asset directories", async () => {
  for (const DATA_DIR of [
    "dist",
    "public/storage",
    "src/temp",
    "node_modules/.flow",
  ])
    await assert.rejects(createApp({ DATA_DIR }), /outside/);
  for (const PUBLIC_URL of [
    "ftp://example.org",
    "https://example.org/test",
    "https://example.org/?test",
  ])
    await assert.rejects(createApp({ PUBLIC_URL }), /HTTP or HTTPS/);
  await assert.rejects(
    createApp({ NODE_ENV: "production" }),
    /Production requires/,
  );
});
test("Startup recovers after a bad key, an unavailable signer, and a second writer", async (t) => {
  const dir = await tmp();
  t.after(() => remove(dir));
  const s = await openStore(dir, {});
  try {
    await s.update((x) => x.orgs.push({ name: "Original" }));
    await assert.rejects(openStore(dir, {}), /locked|busy/i);
  } finally {
    await s.close();
  }
  await assert.rejects(
    openStore(dir, { MASTER_KEY: randomBytes(32).toString("base64") }),
  );
  await assert.rejects(
    createApp({ DATA_DIR: dir, SIGNING_P12: join(dir, "missing.p12") }),
    { code: "ENOENT" },
  );
  const restored = await openStore(dir, {});
  try {
    assert.equal(restored.state.orgs[0].name, "Original");
  } finally {
    await restored.close();
  }
});
test("One-time registration race never duplicates an organization", async (t) => {
  const { url } = await fixture(t);
  const attempts = await Promise.all(
    [0, 1].map(async () =>
      fetch(url + "/api/register", {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          organization: "Duplicate",
          email: "duplicate@example.org",
          password,
        }),
      }),
    ),
  );
  assert.deepEqual(attempts.map((x) => x.status).sort(), [200, 409]);
});
test("Malformed CSV imports stay atomic and role snapshots disclose no file keys", async (t) => {
  const { api } = await fixture(t);
  await register(api);
  for (const rows of [
    [],
    [row, { recipient: "name" }],
    [{ ...row, course: "no\nnewlines" }],
    Array(26).fill(row),
  ])
    await api("/api/jobs", { template: "certificate", rows }, 400);
  const w = await api("/api/workspace");
  assert.equal(w.jobs.length, 0);
  assert.ok(!JSON.stringify(w).includes("master.key"));
});
test("Password change keeps the current device, ends old sessions and requires the new credentials", async (t) => {
  const { api, url } = await fixture(t);
  const email = "a@example.org",
    next = randomBytes(16).toString("hex");
  await register(api);
  const other = client(url);
  await other("/api/login", { email, password });
  await api("/api/password", { current: next, password: next }, 400);
  await api("/api/password", { current: password, password }, 400);
  await api("/api/password", { current: password, password: "short" }, 400);
  const session = (await api("/api/workspace")).user.session;
  await api("/api/password", { current: password, password: next });
  const w = await api("/api/workspace");
  assert.notEqual(w.user.session, session);
  assert.equal(w.sessions.length, 1);
  await other("/api/workspace", null, 401);
  await other("/api/refresh", {}, 401);
  await other("/api/login", { email, password }, 401);
  await other("/api/login", { email, password: next });
});
test("Failed store updates roll back and later updates still succeed", async (t) => {
  const dir = await tmp();
  t.after(() => remove(dir));
  const s = await openStore(dir, {});
  try {
    await assert.rejects(
      s.update((x) => {
        x.orgs.push({ name: "failed" });
        throw Error("rollback");
      }),
    );
    assert.equal(s.state.orgs.length, 0);
    await Promise.all(
      Array.from({ length: 16 }, (_, i) =>
        s.update((x) => x.orgs.push({ name: "org" + i })),
      ),
    );
    assert.equal(s.state.orgs.length, 16);
  } finally {
    await s.close();
  }
});
test("Registration constraints, normalized identity, duplicate account and request shape", async (t) => {
  const { api, url } = await fixture(t);
  const account = {
    organization: "Test",
    email: "Owner@EXAMPLE.org",
    password,
  };
  for (const pw of ["short", "a".repeat(73), "é".repeat(37), " ".repeat(15)])
    await api("/api/register", { ...account, password: pw }, 400);
  await api("/api/register", { ...account, email: "invalid" }, 400);
  await api("/api/register", account);
  await api("/api/register", { ...account, email: "owner@example.org" }, 409);
  const summary = await api("/api/workspace");
  assert.equal(summary.user.email, "owner@example.org");
  for (const field of ["password", "pending", "secret", "refresh"])
    assert.ok(!JSON.stringify(summary).includes('"' + field + '":'));
  const r = await fetch(url + "/api/workspace");
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(
    r.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.ok(r.headers.get("x-request-id"));
  const malformed = await fetch(url + "/api/login", {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
  const large = await fetch(url + "/api/login", {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ note: "a".repeat(132000) }),
  });
  assert.equal(large.status, 413);
});
test("Invitation replacement, email binding, issuer permissions, member removal and session invalidation", async (t) => {
  const { api, url } = await fixture(t);
  await register(api);
  const email = "editor@example.org",
    request = { email, role: "issuer" },
    editor = client(url);
  const old = await api("/api/invites", request);
  const { invite } = await api("/api/invites", request);
  await editor("/api/register", { ...old, email, password }, 403);
  await editor(
    "/api/register",
    { invite, email: "someone@example.org", password },
    403,
  );
  await editor("/api/register", { invite, email, password });
  const me = (await editor("/api/workspace")).user;
  assert.equal(me.role, "issuer");
  await editor("/api/invites", request, 403);
  await editor("/api/members/" + me.id, {}, 403, "DELETE");
  await api("/api/sessions/" + me.session, {}, 404, "DELETE");
  const { id, ...input } = presets[0];
  const saved = await editor("/api/templates", input, 201);
  await editor("/api/templates/" + id, {}, 403, "DELETE");
  await editor("/api/jobs", { template: saved.id, rows: [row] }, 202);
  await editor("/api/templates/" + saved.id, {}, 200, "DELETE");
  await editor("/api/jobs", { template: saved.id, rows: [row] }, 404);
  const w = await finish(editor);
  assert.equal(w.docs.length, 1);
  const path = "/api/docs/" + w.docs[0].id;
  await editor(path + "/link", {});
  await editor(path + "/revoke", {}, 403);
  await editor(path, {}, 403, "DELETE");
  await api(path, {}, 409, "DELETE");
  await api("/api/members/" + me.id, {}, 200, "DELETE");
  await editor("/api/workspace", null, 401);
  await editor("/api/refresh", {}, 401);
  await editor("/api/register", { email, password, invite }, 403);
  assert.equal((await api("/api/workspace")).docs.length, 1);
});
test("Concurrent sessions, revocation, refresh rotation and logout", async (t) => {
  const { api, url } = await fixture(t);
  await register(api);
  const second = client(url);
  await second("/api/login", { email: "a@example.org", password });
  const current = await api("/api/workspace");
  assert.equal(current.sessions.length, 2);
  const another = current.sessions.find((x) => x.id !== current.user.session);
  await api("/api/sessions/" + another.id, {}, 200, "DELETE");
  await second("/api/workspace", null, 401);
  await second("/api/refresh", {}, 401);
  await api("/api/logout", {});
  await api("/api/workspace", null, 401);
  await api("/api/refresh", {}, 401);
});
test("Template editing, malformed batch rollback, legal field names and field labels", async (t) => {
  const { api } = await fixture(t);
  await register(api);
  const { id, ...base } = presets[0];
  for (const body of [
    "{{course}}\n{{bad field}}",
    "{{course}}".repeat(100),
    "a\nb\nc\nd\ne",
    Array.from({ length: 12 }, (_, i) => "{{field" + i + "}}").join(" "),
  ])
    await api("/api/templates", { ...base, body }, 400);
  const tpl = await api(
    "/api/templates",
    { ...base, body: "{{course}} / {{course}} / {{issuer}} / {{date}}" },
    201,
  );
  for (const bad of [
    { ...row, extra: "bad" },
    { ...row, recipient: " " },
    { ...row, recipient: "a".repeat(71) },
    { ...row, course: "a".repeat(160) },
  ]) {
    await api("/api/jobs", { template: tpl.id, rows: [row, bad] }, 400);
  }
  const w = await api("/api/workspace");
  assert.equal(w.used, 0);
  assert.equal(w.jobs.length, 0);
  assert.equal(w.docs.length, 0);
});
test("Two-factor confirmation requires a code, rejects replay and signs out other sessions", async (t) => {
  const { api, url } = await fixture(t);
  await register(api);
  const other = client(url),
    creds = { email: "a@example.org", password };
  await other("/api/login", creds);
  const { secret } = await api("/api/mfa/setup", {});
  const otp = new TOTP({ secret: Secret.fromBase32(secret) });
  const code = otp.generate();
  await api("/api/mfa/confirm", { code: "bad" }, 400);
  await api("/api/mfa/confirm", { code });
  await other("/api/workspace", null, 401);
  await other("/api/refresh", {}, 401);
  await api("/api/mfa/setup", {}, 409);
  await other("/api/login", { ...creds, code }, 401);
  assert.equal((await api("/api/workspace")).sessions.length, 1);
});
test("Atomic concurrent job submissions and audit counts", async (t) => {
  const { api } = await fixture(t);
  await register(api);
  const ids = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      api(
        "/api/jobs",
        {
          template: "certificate",
          rows: [{ ...row, recipient: "Learner " + i }],
        },
        202,
      ),
    ),
  );
  assert.equal(new Set(ids.map((j) => j.id)).size, 6);
  const result = await finish(api);
  assert.equal(result.docs.length, 6);
  assert.equal(result.used, 6);
  assert.equal(
    result.logs.filter((l) => l.event === "Document issued").length,
    6,
  );
  assert.equal(new Set(result.docs.map((d) => d.digest)).size, 6);
});
test("Daily quotas count other pending work in the same tenant only and reset at UTC midnight", () => {
  const job = {
    org: "A",
    day: new Date().toISOString().slice(0, 10),
    total: 99,
    rows: [row],
  };
  const s = { jobs: [job, { ...job, day: "2000-01-01" }] };
  enforceQuota(s, { org: "A" }, 1);
  assert.throws(() => enforceQuota(s, { org: "A" }, 2), { status: 429 });
  enforceQuota(s, { org: "B" }, 25);
  assert.throws(
    () => enforceQuota({ jobs: Array(30).fill(job) }, { org: "B" }, 1),
    { status: 429 },
  );
});
async function finish(api) {
  for (let i = 0; i < 60; i++) {
    const w = await api("/api/workspace");
    if (w.jobs.every((j) => j.done + j.failed === j.total)) return w;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw Error("Queue timeout");
}
test("Template grammar accepts named fields and rejects unsupported markup", () => {
  const { id, ...t } = presets[0];
  assert.deepEqual(validateTemplate(t), t);
  for (const body of [
    "{{bad.field}}",
    "{{#if name}}",
    "<b>Title</b>",
    "{{{name}}}",
    "{{constructor}}",
  ])
    assert.throws(() => validateTemplate({ ...t, body }));
});
test("Encrypted records persist and object tampering is detected", async (t) => {
  const dir = await tmp();
  t.after(() => remove(dir));
  const s = await openStore(dir, {});
  await s.update((x) => x.orgs.push({ name: "Confidential Group" }));
  await s.write("tenant/report", Buffer.from("Private PDF bytes"));
  await s.close();
  const reopened = await openStore(dir, {});
  try {
    assert.equal(reopened.state.orgs[0].name, "Confidential Group");
    assert.ok(
      !(await readFile(join(dir, "state.sqlite"))).includes(
        "Confidential Group",
      ),
    );
    const path = join(dir, "objects/tenant/report");
    const b = await readFile(path);
    assert.ok(!b.includes("Private PDF bytes"));
    b[30] ^= 1;
    await writeFile(path, b);
    await assert.rejects(reopened.read("tenant/report"));
  } finally {
    await reopened.close();
  }
});
test("MFA, origin check, refresh rotation, session termination, lockout", async (t) => {
  const { api } = await fixture(t);
  await api("/api/register", {}, 403, "POST", "https://unrelated.invalid");
  await register(api);
  const old = api.jar.get("refresh");
  await api("/api/refresh", {});
  assert.notEqual(api.jar.get("refresh"), old);
  api.jar.set("refresh", old);
  await api("/api/refresh", {}, 401);
  const { secret } = await api("/api/mfa/setup", {});
  const totp = new TOTP({ secret: Secret.fromBase32(secret) });
  await api("/api/mfa/confirm", { code: totp.generate() });
  await api("/api/logout", {});
  await api("/api/workspace", null, 401);
  const creds = { email: "a@example.org", password };
  assert.ok((await api("/api/login", creds)).mfa);
  await api("/api/login", {
    ...creds,
    code: totp.generate({ timestamp: Date.now() + 30000 }),
  });
  await api("/api/logout", {});
  for (let i = 0; i < 5; i++)
    await api("/api/login", { ...creds, password: password + "0" }, 401);
  await api("/api/login", creds, 401);
});
test("Issuance, issuer privacy, tenant isolation, role checks, signed delivery, revocation and deletion", async (t) => {
  const { api, url, dir } = await fixture(t);
  await register(api);
  const other = client(url),
    viewer = client(url);
  await register(other, "b@example.org");
  const email = "viewer@example.org";
  const { invite } = await api("/api/invites", { email, role: "viewer" });
  await viewer("/api/register", { email, invite, password });
  const { id, ...base } = presets[0];
  const custom = await api("/api/templates", base, 201);
  const job = { template: custom.id, rows: [row, row] };
  await other("/api/jobs", job, 404);
  await viewer("/api/jobs", job, 403);
  await api("/api/jobs", { ...job, rows: Array(26).fill(row) }, 400);
  await api("/api/jobs", { ...job, rows: [{ recipient: "Bob" }] }, 400);
  await api("/api/jobs", job, 202);
  await api(
    "/api/jobs",
    {
      template: "contract",
      rows: [{ recipient: "John", scope: "Design", terms: "Net 30" }],
      password,
    },
    202,
  );
  await api(
    "/api/jobs",
    {
      template: "quote",
      rows: [
        {
          recipient: "Sam",
          description: "Website",
          amount: "USD 300",
          expiry: "Tomorrow",
        },
      ],
      watermark: "DRAFT",
    },
    202,
  );
  const w = await finish(api);
  assert.equal(w.docs.length, 4);
  assert.equal(w.used, 4);
  assert.equal((await other("/api/workspace")).docs.length, 0);
  assert.ok(
    !(await viewer("/api/workspace")).docs.some(
      (d) => d.recipient === row.recipient,
    ),
  );
  const d = w.docs.find((x) => x.kind === "Certificate");
  const path = "/api/docs/" + d.id;
  const publicInfo = await other("/api/public/" + d.id);
  assert.notEqual(publicInfo.recipient, d.recipient);
  await other(path + "/link", {}, 404);
  await viewer(path + "/link", {}, 403);
  await other(path + "/revoke", {}, 404);
  const getLink = async (id) =>
    url + new URL((await api("/api/docs/" + id + "/link", {})).url).pathname;
  const link = await getLink(d.id);
  const bytes = Buffer.from(await (await fetch(link)).arrayBuffer());
  assert.ok(bytes.subarray(0, 5).equals(Buffer.from("%PDF-")));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    publicInfo.digest,
  );
  assert.notEqual(
    createHash("sha256").update(bytes).update("changed").digest("hex"),
    publicInfo.digest,
  );
  assert.equal((await fetch(link + "x")).status, 403);
  const ranges = bytes
    .toString("latin1")
    .match(/\/ByteRange\s*\[\s*0\s+(\d+)\s+(\d+)\s+(\d+)/);
  assert.ok(ranges);
  const [, a, b, c] = ranges.map(Number);
  assert.equal(b + c, bytes.length);
  const sig = Buffer.from(bytes.subarray(a + 1, b - 1).toString(), "hex");
  await writeFile(join(dir, "sig.der"), sig);
  await writeFile(
    join(dir, "data.bin"),
    Buffer.concat([bytes.subarray(0, a), bytes.subarray(b)]),
  );
  execFileSync(
    process.env.OPENSSL ||
      (process.platform === "win32"
        ? "C:/Program Files/Git/usr/bin/openssl.exe"
        : "openssl"),
    [
      "cms",
      "-verify",
      "-binary",
      "-inform",
      "DER",
      "-in",
      "sig.der",
      "-content",
      "data.bin",
      "-noverify",
      "-out",
      "verified.bin",
    ],
    { cwd: dir },
  );
  const locked = w.docs.find((x) => x.kind === "Contract");
  assert.equal(locked.signed, false);
  const protectedPdf = Buffer.from(
    await (await fetch(await getLink(locked.id))).arrayBuffer(),
  );
  assert.ok(protectedPdf.includes("/Encrypt"));
  await assert.rejects(readPDF(protectedPdf, "not-the-password"), /password/i);
  assert.ok((await readPDF(protectedPdf, password)).qr.endsWith(locked.id));
  await api(path + "/revoke", {});
  assert.ok((await api("/api/public/" + d.id)).revoked);
  assert.equal((await fetch(link)).status, 403);
  await api(path, {}, 200, "DELETE");
  await api("/api/public/" + d.id, null, 404);
  assert.ok((await readdir(join(dir, "objects", d.org))).length === 3);
});
