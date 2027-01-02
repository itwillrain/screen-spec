#!/usr/bin/env node
import { createServer } from "node:http";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { readFileSync, mkdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { openFiles } from "./files.mjs";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url));
const { version } = JSON.parse(read("package.json"));
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log(version);
  process.exit(0);
}
if (args.includes("--help")) {
  console.log(
    "screen-spec-web [--port 4317] [--project NAME] [--storage browser|sqlite|files] [--dir docs/screen-spec]",
  );
  process.exit(0);
}
let directory,
  explicitProject,
  port = 4317,
  storage = "browser",
  project = basename(process.cwd()) || "local";
while (args.length) {
  const flag = args.shift(),
    val = args.shift();
  if (flag === "--port" && /^\d+$/.test(val) && +val > 0 && +val <= 65535) port = +val;
  else if (flag === "--storage" && ["browser", "sqlite", "files"].includes(val)) storage = val;
  else if (flag === "--dir" && val) directory = val;
  else if (flag === "--project" && val?.trim() && !val.startsWith("--") && val.length <= 100)
    project = explicitProject = val.trim();
  else {
    console.error("未保存です。引数を確認してください。screen-spec-web --help");
    process.exit(2);
  }
}
if ((storage === "files") !== Boolean(directory)) {
  console.error("--storage files と --dir を一緒に指定してください");
  process.exit(2);
}
let files;
if (directory) {
  try {
    files = openFiles(directory, explicitProject || "Screen Spec");
    project = files.name;
  } catch {
    console.error("台帳を開けません。専用ディレクトリと project.json を確認してください。");
    process.exit(1);
  }
}
const scope = createHash("sha256")
  .update(process.cwd() + "\0" + project + (directory ? "\0files:" + directory : ""))
  .digest("hex");
// One file per workspace. No caller-supplied filesystem paths or project IDs.
async function openDatabase() {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = join(homedir(), ".screen-spec", "local");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, scope + ".sqlite");
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS screens(id TEXT PRIMARY KEY, rev INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS images(key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  const rows = db.prepare("SELECT body FROM screens ORDER BY id");
  const current = db.prepare("SELECT body FROM screens WHERE id=?");
  const add = db.prepare("INSERT OR IGNORE INTO screens VALUES(?,1,?)");
  const update = db.prepare("UPDATE screens SET rev=rev+1, body=? WHERE id=? AND rev=?");
  const image = db.prepare("SELECT value FROM images WHERE key=?");
  const put = db.prepare("INSERT OR IGNORE INTO images VALUES(?,?)");
  return { rows, image, put, update, add, current, file, db };
}
async function openLocal() {
  const { rows, image, put, update, add, current, file, db } = files
    ? { file: directory }
    : await openDatabase();
  const token = randomUUID();
  async function handle(req, send) {
    const reply = (status, data) => send(status, JSON.stringify(data), "application/json");
    const fail = (code) =>
      reply(code, { error: files ? "ファイルに保存できません。" : "SQLiteに保存できません。" });
    if (
      req.headers["x-screen-local"] !== token ||
      (req.headers.origin && req.headers.origin !== "http://" + host + ":" + port)
    )
      return fail(403);
    try {
      const { pathname, searchParams } = new URL(req.url, "http://localhost");
      const pictures = pathname === "/api/images";
      if (!pictures && pathname !== "/api/rows") return fail(404);
      if (req.method === "GET") {
        if (!pictures) return reply(200, files ? files.all() : rows.all().map((x) => JSON.parse(x.body)));
        const found = files ? files.get(searchParams.get("key")) : image.get(searchParams.get("key"));
        return found ? reply(200, found) : fail(404);
      }
      if (req.method !== "PUT" || req.headers["content-type"] !== "application/json") return fail(405);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > (pictures ? 40 : 8) * 1024 * 1024) return fail(413);
        chunks.push(chunk);
      }
      const { row, key, value } = JSON.parse(Buffer.concat(chunks).toString());
      if (pictures) {
        if (
          typeof key !== "string" ||
          !/^[a-f0-9-]{36}$/.test(key) ||
          typeof value !== "string" ||
          !value.startsWith("data:image/png;base64,")
        )
          return fail(400);
        if (files ? !files.put(key, value) : !put.run(key, value).changes && image.get(key).value !== value)
          return fail(409);
        return reply(200, { key });
      }
      const rev = row?.rev ?? 0;
      if (
        typeof row?.id !== "string" ||
        !/^[A-Z][A-Z0-9_-]{1,19}$/.test(row.id) ||
        (!files && (!Number.isSafeInteger(rev) || rev < 0)) ||
        row.d?.id !== row.id ||
        !Array.isArray(row.approved) ||
        !Array.isArray(row.d.fields)
      )
        return fail(400);
      if (files) {
        const result = files.save(row);
        return result.row ? reply(200, result.row) : reply(409, { error: "競合", current: result.current });
      }
      const next = { ...row, rev: rev + 1 };
      const body = JSON.stringify(next);
      const result = rev ? update.run(body, row.id, rev) : add.run(row.id, body);
      if (!result.changes)
        return reply(409, { error: "競合", current: JSON.parse(current.get(row.id)?.body ?? "null") });
      return reply(200, next);
    } catch (error) {
      return fail(error instanceof SyntaxError ? 400 : 500);
    }
  }
  // Node 22.13 can finalize the database while prepared statements are still in use.
  return { token, handle, file, db };
}
let local;
if (storage === "sqlite" || files) {
  try {
    local = await openLocal();
  } catch {
    console.error("SQLiteを開けません。未保存です。保存先と権限を確認してください。");
    process.exit(1);
  }
}
const html = read("web/index.html")
  .toString()
  .replace(
    "<title>",
    local ? '<meta name="' + storage + '" content="' + local.token + '"><title>' : "<title>",
  )
  .replace("SCREEN_SPEC_PROJECT_KEY", scope)
  .replace("SCREEN_SPEC_PROJECT_NAME", () => encodeURIComponent(project));
const plugin = read("web/Screen-Spec-Figma.zip");
const host = "127.0.0.1";
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const send = (code, data, type = "text/plain") => {
    res.writeHead(code, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  };
  if (req.headers.host !== host + ":" + port) return send(403, "Forbidden");
  if (local && path.startsWith("/api/")) return local.handle(req, send);
  if (!["GET", "HEAD"].includes(req.method)) return send(405, "Method not allowed");
  if (path === "/" || path === "/index.html") return send(200, html, "text/html; charset=utf-8");
  if (path === "/Screen-Spec-Figma.zip") return send(200, plugin, "application/zip");
  send(404, "Not found");
});
server.on("error", (e) => {
  console.error("起動できません。", e.code);
  process.exitCode = 1;
});
server.listen(port, host, () =>
  console.log(
    "Screen Spec " +
      version +
      "  http://" +
      host +
      ":" +
      port +
      "/  " +
      (local ? (files ? "ファイル保存: " : "SQLite: ") + local.file : "ブラウザ保存"),
  ),
);
