import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  renameSync,
  readdirSync,
} from "node:fs";
import { openFiles } from "./bin/files.mjs";
const row = {
  id: "S01",
  st: 0,
  v: 1,
  approved: [],
  d: {
    id: "S01",
    title: "検索",
    owner: "",
    purpose: "",
    permission: "",
    event: "",
    when: "",
    success: "",
    fail: "",
    test: "",
    to: "",
    note: "",
    answer: "",
    fields: [["F001", "元", "入力", "必須", "検索"]],
  },
};
function setup(t) {
  const dir = mkdtempSync("ledger-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, db: openFiles(dir, "案件"), path: dir + "/screens/S01.json" };
}
test("portable rows omit transient metadata and preserve unchanged bytes", (t) => {
  const { dir, db, path } = setup(t);
  const saved = db.save({ ...row, requestId: "secret" }).row;
  const before = readFileSync(path, "utf8");
  assert.deepEqual(JSON.parse(before), row);
  const other = openFiles(dir, "another");
  assert.equal(other.name, "案件");
  assert.deepEqual(other.all(), [saved]);
  assert.deepEqual(other.save(saved).row, saved);
  assert.equal(readFileSync(path, "utf8"), before);
  const changed = structuredClone(saved);
  changed.d.fields[0][1] = "新";
  other.save(changed);
  assert.equal(readFileSync(path, "utf8"), before.replace('"元"', '"新"'));
  assert.equal(db.save(saved).current.d.fields[0][1], "新");
  assert.deepEqual(readdirSync(dir).sort(), ["images", "project.json", "screens"]);
});
test("external edits, deletion and damaged content never get overwritten", (t) => {
  const { dir, db, path } = setup(t);
  const old = db.save(row).row;
  writeFileSync(path, JSON.stringify({ ...row, d: { ...row.d, title: "別" } }));
  assert.equal(db.save(old).current.d.title, "別");
  for (const bad of ["{", "{}", JSON.stringify({ ...row, d: { id: "S01", fields: [] } })]) {
    writeFileSync(path, bad);
    assert.throws(() => db.save(old));
    assert.equal(readFileSync(path, "utf8"), bad);
  }
  rmSync(path);
  assert.equal(db.save(old).current, null);
  writeFileSync(dir + "/project.json", "{}");
  assert.throws(() => db.save(row));
});
test("reject parent paths, absolute paths, links and malformed images", (t) => {
  const { dir, db, path } = setup(t);
  for (const p of ["../dir", "/tmp", "a/../b", "C:\\tmp", ".git"]) assert.throws(() => openFiles(p, "案件"));
  assert.throws(() => db.get("../project"));
  assert.throws(() => db.put("a".repeat(36), "data:image/png;base64,YQ=="));
  symlinkSync("../project.json", path);
  assert.throws(() => db.save(row));
  renameSync(dir + "/screens", dir + "/old");
  symlinkSync("old", dir + "/screens", "dir");
  assert.throws(() => db.all());
  assert.throws(() => db.save(row));
});
test(
  "packed CLI initializes a dedicated ledger and serves editable rows with a local token",
  { timeout: 12000 },
  async (t) => {
    const { spawn } = await import("node:child_process");
    const { once } = await import("node:events");
    const { createServer } = await import("node:net");
    const { fileURLToPath } = await import("node:url");
    const dir = mkdtempSync("consumer-");
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const probe = createServer().listen(0, "127.0.0.1");
    await once(probe, "listening");
    const { port } = probe.address();
    await new Promise((done) => probe.close(done));
    const bin = process.env.TEST_BIN || fileURLToPath(new URL("./bin/web.mjs", import.meta.url));
    const cp = spawn(
      process.execPath,
      [bin, "--port", String(port), "--storage", "files", "--dir", "docs/ledger"],
      { cwd: dir },
    );
    t.after(() => cp.kill());
    await once(cp.stdout, "data");
    const url = "http://127.0.0.1:" + port;
    const html = await (await fetch(url)).text();
    const token = html.match(/name="files" content="([^"]+)"/)[1];
    const headers = { "X-Screen-Local": token, "Content-Type": "application/json" };
    const put = () => fetch(url + "/api/rows", { headers, method: "PUT", body: JSON.stringify({ row }) });
    assert.equal((await fetch(url + "/api/rows")).status, 403);
    assert.equal((await put()).status, 200);
    assert.equal((await put()).status, 409);
    assert.deepEqual((await (await fetch(url + "/api/rows", { headers })).json())[0].d, row.d);
    assert.equal((await fetch(url + "/docs/ledger/project.json")).status, 404);
  },
);
