import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { TOTP, Secret } from "otpauth";
import QR from "qrcode";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { check, log, plain } from "./common.js";
import { hash, token } from "./store.js";

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(200).pipe(z.email()),
  password: z
    .string()
    .min(1)
    .refine(
      (p) => Buffer.byteLength(p) <= 72,
      "Password must fit within 72 bytes.",
    ),
});
const newPassword = credentials.shape.password
  .min(12)
  .refine(
    (p) => p.trim().length > 0,
    "Choose a password that contains more than spaces.",
  );
const lifetime = 7 * 86400000;
const totp = (user, secret) =>
  new TOTP({
    issuer: "Flow DocuGen",
    label: user.email,
    secret: Secret.fromBase32(secret),
  });
function verify(user, secret, code) {
  const now = Date.now();
  const delta = totp(user, secret).validate({
    token: code,
    timestamp: now,
    window: 1,
  });
  const tick = Math.floor(now / 30000) + (delta || 0);
  if (delta === null || tick <= (user.tick || 0)) return false;
  user.tick = tick;
  return true;
}
export function auth(app, store, secure) {
  const key = store.derive("session");
  const cookie = { httpOnly: true, sameSite: "strict", secure, path: "/" };
  const dummy = bcrypt.hashSync(token(), 12);
  const gate = rateLimit({
    windowMs: 60000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many attempts. Wait one minute." },
  });
  function session(s, u, r) {
    const refresh = token(32),
      now = Date.now();
    const item = {
      id: token(),
      uid: u.id,
      org: u.org,
      refresh: hash(refresh),
      expires: now + lifetime,
      created: now,
    };
    s.sessions = s.sessions.filter((x) => x.expires > now);
    s.sessions.unshift(item);
    log(s, { ...u, request: r.id }, "Signed in");
    return { item, refresh };
  }
  async function issue(res, { item, refresh }) {
    const jwt = await new SignJWT({ sid: item.id })
      .setSubject(item.uid)
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(key);
    res.cookie("access", jwt, { ...cookie, maxAge: 600000 });
    res.cookie("refresh", refresh, { ...cookie, maxAge: lifetime });
    res.json({ ok: true });
  }
  app.post("/api/register", gate, async (r, res) => {
    const c = credentials
      .extend({
        password: newPassword,
        organization: plain(50).optional(),
        invite: z.string().max(100).optional(),
      })
      .parse(r.body);
    const password = await bcrypt.hash(c.password, 12);
    const result = await store.update((s) => {
      check(
        !s.users.some((u) => u.email === c.email),
        409,
        "This email is already registered.",
      );
      const u = {
        id: token(),
        email: c.email,
        password,
        role: "admin",
        org: token(),
      };
      if (c.invite) {
        const i = s.invites.find(
          (i) =>
            i.hash === hash(c.invite) &&
            i.expires > Date.now() &&
            i.email === c.email,
        );
        check(i, 403, "Invitation invalid or expired.");
        u.org = i.org;
        u.role = i.role;
        s.invites = s.invites.filter((x) => x !== i);
      } else {
        check(c.organization, 400, "Enter an organization name.");
        s.orgs.push({ id: u.org, name: c.organization });
      }
      s.users.push(u);
      log(s, { ...u, request: r.id }, "Account created");
      return session(s, u, r);
    });
    await issue(res, result);
  });
  app.post("/api/login", gate, async (r, res) => {
    const c = credentials
      .extend({ code: z.string().max(8).optional() })
      .parse(r.body);
    const account = store.state.users.find((u) => u.email === c.email);
    const ok = await bcrypt.compare(c.password, account?.password || dummy);
    const result = await store.update((s) => {
      const u = s.users.find((x) => x.id === account?.id);
      if (!u || u.password !== account.password || u.locked > Date.now())
        return null;
      if (ok && u.secret && !c.code) return "mfa";
      if (!ok || (u.secret && !verify(u, u.secret, c.code || ""))) {
        u.fail = (u.fail || 0) + 1;
        if (u.fail >= 5) {
          u.locked = Date.now() + 300000;
          u.fail = 0;
        }
        log(
          s,
          { ...u, request: r.id },
          u.locked > Date.now()
            ? "Login locked for five minutes"
            : "Failed login",
          "",
          true,
        );
        return null;
      }
      u.fail = 0;
      u.locked = 0;
      return session(s, u, r);
    });
    if (result === "mfa") return res.json({ mfa: true });
    check(result, 401, "Check your credentials or try again in five minutes.");
    await issue(res, result);
  });
  const read = (r, name) =>
    r.headers.cookie
      ?.split(/;\s*/)
      .find((x) => x.startsWith(name + "="))
      ?.slice(name.length + 1);
  app.post("/api/refresh", async (r, res) => {
    check(read(r, "refresh"), 401, "Sign in again.");
    const v = hash(read(r, "refresh") || "");
    const result = await store.update((s) => {
      const item = check(
        s.sessions.find((x) => x.refresh === v && x.expires > Date.now()),
        401,
        "Sign in again.",
      );
      const refresh = token(32);
      item.refresh = hash(refresh);
      return { item, refresh };
    });
    await issue(res, result);
  });
  app.use("/api", async (r, res, next) => {
    let claims;
    try {
      claims = (
        await jwtVerify(read(r, "access") || "", key, { algorithms: ["HS256"] })
      ).payload;
    } catch {
      check(false, 401, "Sign in again.");
    }
    const item = check(
      store.state.sessions.find(
        (x) =>
          x.id === claims.sid && x.uid === claims.sub && x.expires > Date.now(),
      ),
      401,
      "Sign in again.",
    );
    const u = check(
      store.state.users.find((u) => u.id === item.uid),
      401,
      "Sign in again.",
    );
    r.user = {
      id: u.id,
      email: u.email,
      role: u.role,
      org: u.org,
      mfa: !!u.secret,
      session: item.id,
      request: r.id,
    };
    r.organization = store.state.orgs.find((o) => o.id === u.org).name;
    next();
  });
  app.post("/api/password", gate, async (r, res) => {
    const { current, password } = z
      .strictObject({
        current: credentials.shape.password,
        password: newPassword,
      })
      .parse(r.body);
    const account = store.state.users.find((x) => x.id === r.user.id);
    check(
      await bcrypt.compare(current, account.password),
      400,
      "Current password is incorrect.",
    );
    check(current !== password, 400, "Choose a different new password.");
    const encoded = await bcrypt.hash(password, 12);
    const result = await store.update((s) => {
      const u = s.users.find((x) => x.id === r.user.id);
      check(
        u &&
          u.password === account.password &&
          s.sessions.some((x) => x.id === r.user.session),
        409,
        "Account changed. Sign in again.",
      );
      u.password = encoded;
      u.fail = 0;
      u.locked = 0;
      delete u.pending;
      delete u.until;
      s.sessions = s.sessions.filter((x) => x.uid !== u.id);
      log(s, r.user, "Password changed");
      return session(s, u, r);
    });
    await issue(res, result);
  });
  app.post("/api/logout", async (r, res) => {
    await store.update((s) => {
      s.sessions = s.sessions.filter((x) => x.id !== r.user.session);
      log(s, r.user, "Signed out");
    });
    res
      .clearCookie("access", cookie)
      .clearCookie("refresh", cookie)
      .json({ ok: true });
  });
  app.delete("/api/sessions/:id", async (r, res) => {
    await store.update((s) => {
      const item = check(
        s.sessions.find((x) => x.id === r.params.id && x.uid === r.user.id),
        404,
        "Session not found.",
      );
      s.sessions = s.sessions.filter((x) => x !== item);
      log(s, r.user, "Session revoked");
    });
    res.json({ ok: true });
  });
  app.post("/api/mfa/setup", gate, async (r, res) => {
    const secret = new Secret({ size: 20 }).base32;
    await store.update((s) => {
      const u = s.users.find((x) => x.id === r.user.id);
      check(!u.secret, 409, "Already enabled.");
      u.pending = secret;
      u.until = Date.now() + 600000;
    });
    res.json({
      secret,
      qr: await QR.toDataURL(totp(r.user, secret).toString()),
    });
  });
  app.post("/api/mfa/confirm", gate, async (r, res) => {
    const code = z
      .string()
      .regex(/^\d{6}$/)
      .parse(r.body.code);
    await store.update((s) => {
      const u = s.users.find((x) => x.id === r.user.id);
      check(
        u.pending && u.until > Date.now() && verify(u, u.pending, code),
        400,
        "Invalid or expired authenticator code.",
      );
      u.secret = u.pending;
      delete u.pending;
      s.sessions = s.sessions.filter(
        (x) => x.uid !== u.id || x.id === r.user.session,
      );
      log(s, r.user, "Authenticator enabled");
    });
    res.json({ ok: true });
  });
  app.post("/api/invites", admin, async (r, res) => {
    const { email, role } = z
      .strictObject({
        email: z.email().max(200).toLowerCase(),
        role: z.enum(["issuer", "viewer"]),
      })
      .parse(r.body);
    const invite = token();
    await store.update((s) => {
      check(
        !s.users.some((u) => u.email === email),
        409,
        "Email already registered.",
      );
      s.invites = s.invites.filter(
        (i) =>
          i.expires > Date.now() &&
          !(i.org === r.user.org && i.email === email),
      );
      s.invites.push({
        org: r.user.org,
        email,
        role,
        hash: hash(invite),
        expires: Date.now() + 86400000,
      });
      log(s, r.user, "Invitation created", role);
    });
    res.json({ invite });
  });
  app.delete("/api/members/:id", admin, async (r, res) => {
    await store.update((s) => {
      const u = check(
        s.users.find(
          (x) =>
            x.org === r.user.org && x.id === r.params.id && x.role !== "admin",
        ),
        404,
        "Member not found.",
      );
      s.users = s.users.filter((x) => x !== u);
      s.sessions = s.sessions.filter((x) => x.uid !== u.id);
      log(s, r.user, "Member removed");
    });
    res.json({ ok: true });
  });
}
export function admin(r, res, next) {
  check(r.user.role === "admin", 403, "Administrator required.");
  next();
}
export function writer(r, res, next) {
  check(r.user.role !== "viewer", 403, "Issuer access required.");
  next();
}
