import { backup, restore } from "../scripts/backup.js";
import { openStore, token } from "../server/store.js";
import { join } from "node:path";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import test from "node:test";
test("Offline backup and restore preserve encrypted records, PDF and key, reject incorrect password", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "flow-backup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const orig = join(root, "original"),
    dest = join(root, "restored"),
    file = join(root, "archive.flowbackup"),
    pass = token();
  const s = await openStore(orig, {});
  await s.update((x) => x.orgs.push({ name: "Example" }));
  await s.write("team/file.pdf", Buffer.from("sample"));
  await s.close();
  backup(orig, file, pass);
  assert.throws(() => backup(orig, file, pass), { code: "EEXIST" });
  const damaged = await readFile(file);
  damaged[damaged.length - 1] ^= 1;
  const badFile = join(root, "damaged.flowbackup");
  await writeFile(badFile, damaged);
  assert.throws(() => restore(badFile, dest, pass));
  assert.throws(() => restore(file, dest, token()));
  restore(file, dest, pass);
  const reopened = await openStore(dest, {});
  try {
    assert.equal(reopened.state.orgs[0].name, "Example");
    assert.equal((await reopened.read("team/file.pdf")).toString(), "sample");
  } finally {
    await reopened.close();
  }
});
