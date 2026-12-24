import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
} from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
export const token = (n = 24) => randomBytes(n).toString("base64url");
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export async function openStore(dir, env) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "master.key");
  if (env.MONGO_URL && !env.MASTER_KEY)
    throw Error("Set MASTER_KEY before connecting to MongoDB");
  if (!env.MASTER_KEY && !existsSync(path)) {
    if (existsSync(join(dir, "state.sqlite")) || env.MONGO_URL)
      throw Error("Provide the original MASTER_KEY");
    writeFileSync(path, randomBytes(32), { mode: 0o600, flag: "wx" });
  }
  const key = env.MASTER_KEY
    ? Buffer.from(env.MASTER_KEY, "base64")
    : readFileSync(path);
  if (key.length !== 32)
    throw Error("MASTER_KEY must be 32 bytes encoded in base64");
  const derive = (label) => createHmac("sha256", key).update(label).digest();
  function encrypt(data, label) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", derive(label), iv);
    const bytes = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), bytes]);
  }
  function decrypt(b, label) {
    const c = createDecipheriv("aes-256-gcm", derive(label), b.subarray(0, 12));
    c.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([c.update(b.subarray(28)), c.final()]);
  }
  let load,
    save,
    close,
    revision = 0;
  if (env.MONGO_URL) {
    const { MongoClient } = await import("mongodb");
    const client = await new MongoClient(env.MONGO_URL, {
      promoteBuffers: true,
    }).connect();
    const col = client.db().collection("workspace");
    load = async () => {
      const row = await col.findOne({ _id: "flow" });
      revision = row?.revision ?? 0;
      return row?.data;
    };
    save = async (data) => {
      const r = await col.replaceOne(
        { _id: "flow", revision },
        { _id: "flow", revision: revision + 1, data },
        { upsert: revision === 0 },
      );
      if (!r.modifiedCount && !r.upsertedCount)
        throw Error("Concurrent database writer");
      revision++;
    };
    close = () => client.close();
  } else {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(dir, "state.sqlite"));
    try {
      db.exec(
        "CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, data BLOB); PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;",
      );
    } catch (err) {
      db.close();
      throw err;
    }
    load = () => db.prepare("SELECT data FROM state WHERE id=1").get()?.data;
    save = (b) =>
      db.prepare("INSERT OR REPLACE INTO state VALUES (1,?)").run(b);
    close = () => db.close();
  }
  let state;
  try {
    const raw = await load();
    state = raw
      ? JSON.parse(decrypt(Buffer.from(raw), "state"))
      : {
          orgs: [],
          users: [],
          sessions: [],
          docs: [],
          templates: [],
          logs: [],
          jobs: [],
          links: [],
          invites: [],
        };
  } catch (error) {
    await close();
    throw error;
  }
  let chain = Promise.resolve();
  function update(fn) {
    const result = chain.then(async () => {
      const next = structuredClone(state);
      const value = fn(next);
      const encoded = Buffer.from(JSON.stringify(next));
      if (encoded.length > 15_000_000)
        throw Error("Workspace storage limit reached");
      await save(encrypt(encoded, "state"));
      state = next;
      return value;
    });
    chain = result.catch(() => {});
    return result;
  }
  let get, put, remove;
  if (env.S3_BUCKET) {
    const {
      S3Client,
      GetObjectCommand,
      PutObjectCommand,
      DeleteObjectCommand,
    } = await import("@aws-sdk/client-s3");
    const s3 = new S3Client({
      region: env.AWS_REGION || "us-east-1",
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: !!env.S3_ENDPOINT,
    });
    const params = (Key) => ({ Bucket: env.S3_BUCKET, Key });
    get = async (k) =>
      Buffer.from(
        await (
          await s3.send(new GetObjectCommand(params(k)))
        ).Body.transformToByteArray(),
      );
    put = (k, Body) => s3.send(new PutObjectCommand({ ...params(k), Body }));
    remove = (k) => s3.send(new DeleteObjectCommand(params(k)));
  } else {
    const file = (k) => join(dir, "objects", k);
    get = (k) => readFile(file(k));
    put = (k, b) => {
      mkdirSync(file(k.split("/")[0]), { recursive: true });
      return writeFile(file(k), b, { mode: 0o600 });
    };
    remove = (k) => rm(file(k), { force: true });
  }
  return {
    get state() {
      return state;
    },
    update,
    derive,
    encrypt,
    decrypt,
    close: async () => {
      await chain;
      await close();
    },
    read: async (k) => decrypt(await get(k), k),
    write: (k, b) => put(k, encrypt(b, k)),
    remove,
  };
}
