import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";
import { openStore, hash, token } from "./store.js";
import {
  check,
  mask,
  plain,
  templateSchema,
  validateTemplate,
  log,
} from "./common.js";
import { auth, writer, admin } from "./auth.js";
import { signing } from "./sign.js";
import { render } from "../renderer/run.js";
import { presets, fields, dateLabel, merge, limit } from "../shared.js";

const today = () => new Date().toISOString().slice(0, 10);
export const usage = (s) =>
  s.jobs.filter((j) => j.day === today()).reduce((n, j) => n + j.total, 0);
export function enforceQuota(s, user, count) {
  check(
    usage({ jobs: scoped(s.jobs, user) }) + count <= limit,
    429,
    "Daily document quota reached.",
  );
  check(
    s.jobs.filter((j) => j.rows.length).length < 30,
    429,
    "Queue full. Try again later.",
  );
}
const findDoc = (s, r) =>
  check(
    s.docs.find((d) => d.id === r.params.id && d.org === r.user.org),
    404,
    "Document not found.",
  );
const scoped = (list, u) => list.filter((x) => x.org === u.org);
// Existing ownerless records belong to the workspace. Personal templates
// never inherit workspace-wide visibility, even for administrators.
const accessibleTemplates = (s, u) =>
  scoped(s.templates, u).filter((t) => !t.owner || t.owner === u.id);
const template = (s, u, id) =>
  check(
    [...presets, ...accessibleTemplates(s, u)].find((x) => x.id === id),
    404,
    "Template not found.",
  );
const objectKey = (d) => d.org + "/" + d.id + ".pdf";
export async function createApp(env = process.env) {
  const dir = resolve(env.DATA_DIR || ".flow");
  for (const root of ["dist", "public", "src", "node_modules"]) {
    const path = relative(resolve(root), dir);
    if (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep))
      throw Error("Choose DATA_DIR outside " + root);
  }
  const publicUrl = new URL(
    env.PUBLIC_URL || "http://localhost:" + (env.PORT || 4120),
  );
  if (
    !["http:", "https:"].includes(publicUrl.protocol) ||
    publicUrl.pathname !== "/" ||
    publicUrl.search ||
    publicUrl.hash ||
    publicUrl.username ||
    publicUrl.password
  )
    throw Error("PUBLIC_URL must be an HTTP or HTTPS origin without a path.");
  const origin = publicUrl.origin;
  const secure = origin.startsWith("https:");
  if (
    env.NODE_ENV === "production" &&
    (!secure || !env.MASTER_KEY || !env.RENDER_SOCKET || !env.SIGNING_P12)
  )
    throw Error(
      "Production requires HTTPS PUBLIC_URL, MASTER_KEY, RENDER_SOCKET and SIGNING_P12.",
    );
  const store = await openStore(dir, env);
  let sign;
  try {
    sign = signing(dir, store, env);
  } catch (error) {
    await store.close();
    throw error;
  }
  const app = express();
  if (env.PROXY_HOPS) app.set("trust proxy", Number(env.PROXY_HOPS));
  app.disable("x-powered-by");
  app.use(
    helmet({
      strictTransportSecurity: secure,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: secure ? [] : null,
        },
      },
      referrerPolicy: { policy: "no-referrer" },
    }),
  );
  app.use((r, res, next) => {
    r.id = token(10);
    res.set("X-Request-ID", r.id);
    if (r.path.startsWith("/api/") || r.path.startsWith("/download/"))
      res.set("Cache-Control", "no-store");
    check(
      r.method === "GET" ||
        r.method === "HEAD" ||
        (r.headers.origin === origin && r.is("application/json")),
      403,
      "Request origin or content type rejected.",
    );
    next();
  });
  app.get("/health", (_, res) =>
    res.json({ ok: true, service: "flow-docugen" }),
  );
  app.use(
    ["/api", "/download"],
    rateLimit({
      limit: 240,
      windowMs: 60000,
      legacyHeaders: false,
      standardHeaders: "draft-8",
      message: { error: "Please slow down and try again." },
    }),
  );
  // Allow a full CSV batch plus a normalized header logo on the job route.
  const json = express.json({ limit: "128kb", strict: true });
  const jobJson = express.json({ limit: "192kb", strict: true });
  app.use((r, res, next) =>
    (r.path === "/api/jobs" ? jobJson : json)(r, res, next),
  );
  app.get("/api/public/:id", (r, res) => {
    const doc = check(
      store.state.docs.find((d) => d.id === r.params.id),
      404,
      "No issued document found for this ID.",
    );
    const org = store.state.orgs.find((o) => o.id === doc.org);
    res.json({
      id: doc.id,
      issuer: doc.issuer ?? org.name,
      workspace: org.name,
      kind: doc.kind,
      recipient: mask(doc.recipient),
      created: doc.created,
      revoked: doc.revoked,
      digest: doc.digest,
      signed: doc.signed,
    });
  });
  function mac(id, expiry, nonce) {
    return createHmac("sha256", store.derive("download"))
      .update([id, expiry, nonce].join("."))
      .digest("base64url");
  }
  app.get("/download/:id/:expiry/:nonce/:signature", async (r, res) => {
    const { id, expiry, nonce, signature } = r.params;
    const valid = () => {
      const d = store.state.docs.find((d) => d.id === id && !d.revoked);
      check(
        d &&
          Number(expiry) > Date.now() &&
          signature.length === 43 &&
          /^[\w-]+$/.test(signature) &&
          timingSafeEqual(
            Buffer.from(signature),
            Buffer.from(mac(id, expiry, nonce)),
          ),
        403,
        "Link invalid, expired or revoked.",
      );
      return d;
    };
    const d = valid();
    const bytes = await store.read(objectKey(d));
    valid();
    check(hash(bytes) === d.digest, 500, "Integrity check failed.");
    await store.update((s) =>
      log(s, { org: d.org, id: "link", request: r.id }, "PDF downloaded", id),
    );
    res.attachment("Flow-" + id + ".pdf").send(bytes);
  });
  auth(app, store, secure);
  app.get("/api/workspace", (r, res) => {
    const s = store.state,
      u = r.user,
      admin = u.role === "admin",
      own = (list) => scoped(list, u);
    const jobs = own(s.jobs);
    res.json({
      user: u,
      organization: r.organization,
      localSigner: !env.SIGNING_P12,
      isolated: !!env.RENDER_SOCKET,
      templates: [...presets, ...accessibleTemplates(s, u)],
      docs: own(s.docs).map((d) => ({
        ...d,
        recipient: u.role === "viewer" ? mask(d.recipient) : d.recipient,
      })),
      jobs: jobs
        .slice(0, 50)
        .map(({ id, total, done, failed, name, created, privateOwner }) => ({
          id,
          total,
          done,
          failed,
          name:
            privateOwner && privateOwner !== u.id ? "Personal template" : name,
          created,
        })),
      used: usage({ jobs }),
      limit,
      sessions: s.sessions
        .filter((x) => x.uid === u.id && x.expires > Date.now())
        .map(({ id, created }) => ({ id, created })),
      logs: own(s.logs)
        .filter((l) => admin || l.actor === u.id)
        .slice(0, 100),
      members: own(s.users)
        .filter((x) => admin || x.id === u.id)
        .map(({ id, email, role }) => ({ id, email, role })),
    });
  });
  app.post("/api/templates", writer, async (r, res) => {
    const { visibility, ...input } = validateTemplate(
      r.body,
      templateSchema.extend({
        visibility: z.enum(["personal", "workspace"]).default("personal"),
      }),
    );
    const t = {
      ...input,
      id: token(12),
      org: r.user.org,
      ...(visibility === "personal" ? { owner: r.user.id, version: 1 } : {}),
    };
    await store.update((s) => {
      check(
        scoped(s.templates, r.user).filter((x) => x.owner === t.owner).length <
          100,
        409,
        "Template limit reached.",
      );
      s.templates.unshift(t);
      log(s, r.user, "Template saved", t.owner ? "Personal" : t.id);
    });
    res.status(201).json(t);
  });
  app.put("/api/templates/:id", writer, async (r, res) => {
    const { version, ...changes } = validateTemplate(
      r.body,
      templateSchema.extend({ version: z.number().int().positive() }),
    );
    const saved = await store.update((s) => {
      const t = template(s, r.user, r.params.id);
      check(
        t.owner === r.user.id,
        403,
        "Save a personal copy to edit this template.",
      );
      check(
        t.version === version,
        409,
        "This template changed elsewhere. Reopen it to see the latest version.",
      );
      Object.assign(t, changes, { version: version + 1 });
      log(s, r.user, "Personal template updated");
      return t;
    });
    res.json(saved);
  });
  app.delete("/api/templates/:id", writer, async (r, res) => {
    await store.update((s) => {
      const t = template(s, r.user, r.params.id);
      check(t.org, 403, "Built-in templates are permanent.");
      s.templates = s.templates.filter((x) => x !== t);
      log(s, r.user, "Template removed", t.owner ? "Personal" : t.id);
    });
    res.json({ ok: true });
  });
  let running,
    closing = false;
  async function work() {
    while (!closing) {
      const job = store.state.jobs.findLast((x) => x.rows.length);
      if (!job) return;
      const { id, values } = job.rows[0],
        t = job.template,
        // A queued batch keeps the issue date shown before submission.
        created = job.created,
        date = dateLabel(created);
      const doc = {
        org: job.org,
        id,
        job: job.id,
        title: t.title,
        issuer: job.issuer,
        kind: t.kind,
        recipient: values.recipient,
        created,
        signed: !job.password,
        revoked: null,
      };
      let ok = false;
      try {
        const bytes = await render(
          {
            ...t,
            issuer: job.issuer,
            recipient: values.recipient,
            body: merge(t, { ...values, date, issuer: job.issuer }),
            date,
            id,
            url: origin + "/verify/" + id,
            watermark: job.watermark,
            password: job.password,
          },
          env.RENDER_SOCKET,
        );
        const final = doc.signed ? await sign(bytes) : bytes;
        doc.digest = hash(final);
        await store.write(objectKey(doc), final);
        ok = true;
      } catch (err) {
        console.error(
          "Failed PDF job",
          job.id,
          err.name,
          err.code || "render/sign/store",
        );
      }
      await store.update((s) => {
        const j = s.jobs.find((x) => x.id === job.id);
        j.rows.shift();
        if (ok) {
          s.docs.unshift(doc);
          j.done++;
        } else {
          j.failed++;
        }
        log(
          s,
          { org: j.org, id: j.actor, request: j.request },
          ok ? "Document issued" : "Generation failed",
          id,
          !ok,
        );
        if (!j.rows.length) {
          delete j.password;
          delete j.template;
          delete j.watermark;
        }
      });
    }
  }
  function kick() {
    if (!running && !closing)
      running = work()
        .catch((e) => console.error("Queue paused", e.name))
        .finally(() => {
          running = null;
          if (!closing && store.state.jobs.some((j) => j.rows.length))
            setTimeout(kick, 1000).unref();
        });
  }
  kick();
  // A preview reserves no storage or quota. Bind its random job ID to the
  // issuer and UTC day, then derive independent document IDs for each row.
  const previewKey = store.derive("preview");
  function previewToken(user, day, id) {
    return createHmac("sha256", previewKey)
      .update([user.org, user.id, day, origin, id].join("."))
      .digest("base64url");
  }
  function rowId(id, index) {
    return createHmac("sha256", previewKey)
      .update("row." + id + "." + index)
      .digest()
      .subarray(0, 16)
      .toString("base64url");
  }
  app.post("/api/preview", writer, (r, res) => {
    const now = new Date(),
      id = token(12);
    const day = now.toISOString().slice(0, 10);
    res.json({
      ticket: id + "." + previewToken(r.user, day, id),
      origin,
      date: dateLabel(now),
      ids: Array.from({ length: 25 }, (_, index) => rowId(id, index)),
    });
  });
  app.post("/api/jobs", writer, async (r, res) => {
    const data = z
      .strictObject({
        template: z.string(),
        templateVersion: z.number().int().positive().optional(),
        preview: z
          .string()
          .regex(/^[\w-]{16}\.[\w-]{43}$/)
          .optional(),
        header: templateSchema.shape.header,
        logo: templateSchema.shape.logo,
        logoSize: templateSchema.shape.logoSize,
        issuer: templateSchema.shape.issuer,
        showQr: templateSchema.shape.showQr,
        rows: z
          .array(z.record(z.string(), plain(250)))
          .min(1)
          .max(25),
        watermark: plain(28).optional(),
        password: z
          .string()
          .min(12)
          .max(64)
          .regex(/^[!-~]+$/)
          .optional(),
      })
      .parse(r.body);
    const id = data.preview?.slice(0, 16) ?? token(12);
    await store.update((s) => {
      const created = Date.now(),
        day = new Date(created).toISOString().slice(0, 10);
      if (data.preview) {
        check(
          timingSafeEqual(
            Buffer.from(data.preview.slice(17)),
            Buffer.from(previewToken(r.user, day, id)),
          ) && !s.jobs.some((j) => j.id === id),
          412,
          "Preview expired or already used. Review the updated preview before generating.",
        );
      }
      const t = template(s, r.user, data.template),
        keys = fields(t);
      check(
        data.templateVersion === undefined ||
          data.templateVersion === t.version,
        409,
        "This template has changed. Reopen it before generating.",
      );
      const issuer = data.issuer ?? t.issuer ?? r.organization;
      const header = data.header ?? t.header ?? r.organization;
      const logo = data.logo === undefined ? t.logo : data.logo;
      const logoSize = data.logoSize ?? t.logoSize ?? 100;
      const showQr = data.showQr ?? t.showQr ?? true;
      const rows = data.rows.map((values, index) => {
        check(
          Object.keys(values).length === keys.length &&
            keys.every((k) => Object.hasOwn(values, k)),
          400,
          "Each row must match the template fields.",
        );
        check(
          values.recipient.length <= 70,
          400,
          "Recipient names must be at most 70 characters.",
        );
        const body = merge(t, {
          ...values,
          issuer,
          date: dateLabel(created),
        });
        check(
          body.length <= (t.kind === "Certificate" ? 290 : 1100) &&
            body.split("\n").length <= (t.kind === "Certificate" ? 4 : 18),
          400,
          "Shorten the document text to fit one page.",
        );
        return { values, id: data.preview ? rowId(id, index) : token(16) };
      });
      enforceQuota(s, r.user, rows.length);
      s.jobs = s.jobs.filter(
        (j) => j.rows.length || Date.now() - j.created < 30 * 86400000,
      );
      s.jobs.unshift({
        id,
        org: r.user.org,
        actor: r.user.id,
        request: r.id,
        issuer,
        day,
        created,
        template: { ...t, header, logo, logoSize, showQr },
        privateOwner: t.owner,
        name: t.name,
        total: rows.length,
        done: 0,
        failed: 0,
        watermark: data.watermark,
        password: data.password,
        rows,
      });
      log(s, r.user, "Generation queued", id);
    });
    kick();
    res.status(202).json({ id });
  });
  app.post("/api/docs/:id/link", writer, async (r, res) => {
    const d = findDoc(store.state, r);
    check(!d.revoked, 409, "Document revoked.");
    const expiry = Date.now() + 300000,
      nonce = token(12);
    await store.update((s) => log(s, r.user, "Download link created", d.id));
    res.json({
      url:
        origin +
        "/download/" +
        d.id +
        "/" +
        expiry +
        "/" +
        nonce +
        "/" +
        mac(d.id, expiry, nonce),
      expiry,
    });
  });
  app.post("/api/docs/:id/revoke", admin, async (r, res) => {
    await store.update((s) => {
      const d = findDoc(s, r);
      check(!d.revoked, 409, "Already revoked.");
      d.revoked = Date.now();
      log(s, r.user, "Document revoked", d.id, true);
    });
    res.json({ ok: true });
  });
  app.delete("/api/docs/:id", admin, async (r, res) => {
    const d = findDoc(store.state, r);
    check(d.revoked, 409, "Revoke before deleting.");
    await store.remove(objectKey(d));
    await store.update((s) => {
      s.docs = s.docs.filter((x) => x.id !== d.id);
      log(s, r.user, "Document deleted", d.id);
    });
    res.json({ ok: true });
  });
  app.use("/api", () => check(false, 404, "Unknown endpoint."));
  app.use(express.static(resolve("dist"), { index: false }));
  app.get(["/", "/verify", "/verify/:id", "/join/:id"], (_, res) =>
    res.sendFile(resolve("dist/index.html")),
  );
  app.use((e, r, res, next) => {
    const invalid = e instanceof z.ZodError;
    const status = invalid ? 400 : e.status || 500;
    if (status >= 500) console.error("Request failed", r.id, e.name, e.code);
    res.status(status).json({
      error: invalid
        ? e.issues[0].message
        : status >= 500
          ? "Server error. Reference " + r.id
          : status === 413
            ? "Request too large."
            : e.type
              ? "Invalid JSON."
              : e.message,
    });
  });
  return {
    app,
    close: async () => {
      closing = true;
      await running;
      await store.close();
    },
  };
}
