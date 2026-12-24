import { z } from "zod";
import { PNG } from "pngjs";
import { token } from "./store.js";
import {
  kinds,
  palette,
  fieldPattern,
  fields,
  designs,
  logoSizeRange,
} from "../shared.js";
export function check(value, status = 400, message = "Invalid request.") {
  if (!value) throw Object.assign(new Error(message), { status });
  return value;
}
export function log(s, actor, event, detail = "", alert = false) {
  s.logs.unshift({
    id: token(8),
    org: actor.org,
    actor: actor.id,
    event,
    detail,
    alert,
    at: Date.now(),
    request: actor.request,
  });
  s.logs = s.logs
    .filter((x) => x.at > Date.now() - 90 * 86400000)
    .slice(0, 5000);
}
export const plain = (n) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .regex(
      /^[\x20-\x7e\xa0-\xff€‘’“”–—•]+$/,
      "Use single-line Latin text without control characters.",
    );
const documentLabel = (max) =>
  plain(max).regex(
    /^[^{}<>]+$/,
    "Use plain text for the header, heading and issuer.",
  );
const pngPrefix = "data:image/png;base64,";
const logoSchema = z
  .string()
  .max(65536)
  .startsWith(pngPrefix)
  .transform((value, ctx) => {
    try {
      const bytes = Buffer.from(value.slice(pngPrefix.length), "base64");
      // Bound decoding before pngjs allocates pixels. Only accept a single,
      // non-interlaced 8-bit PNG header, as produced by the upload canvas.
      if (
        bytes.readUInt32BE(8) !== 13 ||
        bytes.toString("latin1", 12, 16) !== "IHDR" ||
        bytes.readUInt32BE(16) === 0 ||
        bytes.readUInt32BE(16) > 512 ||
        bytes.readUInt32BE(20) === 0 ||
        bytes.readUInt32BE(20) > 160 ||
        bytes[24] !== 8 ||
        bytes[28] !== 0
      )
        throw Error();
      for (
        let pos = 33;
        pos < bytes.length;
        pos += bytes.readUInt32BE(pos) + 12
      ) {
        if (bytes.toString("latin1", pos + 4, pos + 8) === "IHDR")
          throw Error();
      }
      const { width, height, data } = PNG.sync.read(bytes);
      const clean =
        pngPrefix + PNG.sync.write({ width, height, data }).toString("base64");
      if (clean.length <= 65536) return clean;
    } catch {
      // Report a normal validation error for malformed or unsupported images.
    }
    ctx.addIssue({
      code: "custom",
      message: "Choose a valid, smaller header logo.",
    });
    return z.NEVER;
  });
export const templateSchema = z.strictObject({
  name: plain(48),
  kind: z.enum(kinds),
  color: z.enum(palette),
  design: z.enum(designs).optional(),
  title: documentLabel(56),
  header: z.union([z.literal(""), documentLabel(50)]).optional(),
  logo: logoSchema.nullable().optional(),
  logoSize: z
    .number()
    .int()
    .min(logoSizeRange.min)
    .max(logoSizeRange.max)
    .optional(),
  issuer: documentLabel(50).optional(),
  showQr: z.boolean().optional(),
  body: z
    .string()
    .trim()
    .min(1)
    .max(900)
    .regex(/^[\x20-\x7e\xa0-\xff€‘’“”–—•\n]+$/),
});
export function validateTemplate(t, schema = templateSchema) {
  const clean = schema.parse(t);
  check(
    !/[{}<>]/.test(clean.body.replace(fieldPattern, "")),
    400,
    "Use plain text and simple fields such as {{course}}.",
  );
  const cert = clean.kind === "Certificate";
  check(
    clean.body.split("\n").length <= (cert ? 4 : 18) &&
      clean.body.replace(fieldPattern, "x").length <= (cert ? 290 : 1100),
    400,
    "Shorten the template to fit this layout.",
  );
  const labels = fields(clean);
  check(
    labels.length <= 12 &&
      !labels.some((k) => ["constructor", "prototype"].includes(k)),
    400,
    "Choose up to 12 safe field names.",
  );
  return clean;
}
export const mask = (str) =>
  str.slice(0, 1) + "•••" + (str.length > 3 ? str.slice(-1) : "");
