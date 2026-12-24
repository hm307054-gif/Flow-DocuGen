import { DatabaseSync } from "node:sqlite";
import {
  scryptSync,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";

function key(pass, salt) {
  if (!pass || pass.length < 16)
    throw Error("Set FLOW_BACKUP_PASSWORD to at least 16 characters.");
  return scryptSync(pass, salt, 32, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 256 * 1024 * 1024,
  });
}
const allowed =
  /^(state\.sqlite|master\.key|local-signer\.enc|objects\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.pdf)$/;
export function backup(dir, out, pass) {
  dir = resolve(dir);
  if (
    !existsSync(join(dir, "master.key")) ||
    !existsSync(join(dir, "state.sqlite"))
  )
    throw Error("Only local auto-key workspaces supported.");
  const db = new DatabaseSync(join(dir, "state.sqlite"), { open: true });
  try {
    db.exec("BEGIN EXCLUSIVE");
    const files = [];
    for (const entry of readdirSync(dir, {
      recursive: true,
      withFileTypes: true,
    })) {
      const file = join(entry.parentPath, entry.name);
      const id = file.slice(resolve(dir).length + 1).replaceAll("\\", "/");
      if (entry.isFile() && allowed.test(id))
        files.push([id, readFileSync(file).toString("base64")]);
    }
    if (
      !files.some(([k]) => k === "state.sqlite") ||
      !files.some(([k]) => k === "master.key")
    )
      throw Error("Workspace incomplete.");
    const salt = randomBytes(16),
      iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key(pass, salt), iv);
    const bytes = Buffer.concat([
      c.update(gzipSync(JSON.stringify(files))),
      c.final(),
    ]);
    writeFileSync(
      out,
      Buffer.concat([Buffer.from("FLOW1"), salt, iv, c.getAuthTag(), bytes]),
      { flag: "wx", mode: 0o600 },
    );
  } finally {
    db.close();
  }
}
export function restore(file, dest, pass) {
  const b = readFileSync(file);
  if (b.subarray(0, 5).toString() !== "FLOW1")
    throw Error("Unknown backup format");
  const c = createDecipheriv(
    "aes-256-gcm",
    key(pass, b.subarray(5, 21)),
    b.subarray(21, 33),
  );
  c.setAuthTag(b.subarray(33, 49));
  const files = JSON.parse(
    gunzipSync(Buffer.concat([c.update(b.subarray(49)), c.final()])),
  );
  if (!files.every(([id]) => allowed.test(id)))
    throw Error("Unexpected archive path");
  mkdirSync(dest, { mode: 0o700 });
  for (const [id, v] of files) {
    const path = join(dest, id);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, Buffer.from(v, "base64"), { mode: 0o600, flag: "wx" });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [, , action, file, dest] = process.argv;
  if (action === "create" && file?.endsWith(".flowbackup"))
    backup(resolve(".flow"), file, process.env.FLOW_BACKUP_PASSWORD);
  else if (action === "restore" && file && dest?.match(/^restored[\w-]*$/))
    restore(file, resolve(dest), process.env.FLOW_BACKUP_PASSWORD);
  else
    throw Error(
      "Use create filename.flowbackup or restore filename.flowbackup restored-name",
    );
  console.log("Backup operation completed.");
}
