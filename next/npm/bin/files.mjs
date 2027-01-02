import { isDeepStrictEqual } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { crc32 } from "node:zlib";
import { join } from "node:path";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  rmdirSync,
} from "node:fs";

const screen = /^[A-Z][A-Z0-9_-]{1,19}$/;
const image = /^[a-f0-9-]{36}$/;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const encode = (value) => JSON.stringify(value, null, 2) + "\n";
const prefix = "data:image/png;base64,";
function check(ok) {
  if (!ok) throw Error("Invalid ledger");
}

function png(bytes) {
  check(bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a");
  let pixels = false;
  for (let i = 8; i < bytes.length;) {
    const n = bytes.readUInt32BE(i),
      end = i + 8 + n,
      type = bytes.toString("ascii", i + 4, i + 8);
    check(i !== 8 || (type === "IHDR" && n === 13));
    check(end + 4 <= bytes.length && crc32(bytes.subarray(i + 4, end)) === bytes.readUInt32BE(end));
    if (type === "IDAT") pixels = true;
    i = end + 4;
    if (type === "IEND") {
      check(pixels && !n && i === bytes.length);
      return bytes;
    }
  }
  throw Error("Incomplete PNG");
}

function read(path, limit) {
  const s = lstatSync(path);
  check(s.isFile() && s.nlink === 1 && s.size <= limit);
  return readFileSync(path);
}
function atomic(path, bytes, verify) {
  const tmp = path + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, bytes, { flag: "wx", mode: 0o600, flush: true });
  try {
    verify();
    renameSync(tmp, path);
  } finally {
    if (lstatSync(tmp, { throwIfNoEntry: false })) unlinkSync(tmp);
  }
}

// Only CLI-selected, dedicated directories under the working tree.
export function openFiles(dir, name) {
  const parts = dir.split("/");
  for (const part of parts)
    check(/^[a-zA-Z0-9_\p{L}][a-zA-Z0-9_. \p{L}-]*$/u.test(part) && !/[. ]$/.test(part));
  function guard(create = false) {
    let path = process.cwd();
    for (const part of parts) {
      path = join(path, part);
      if (create && !lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path);
      check(lstatSync(path).isDirectory());
    }
    return path;
  }
  const root = guard(true);
  const manifest = join(root, "project.json"),
    lock = join(root, ".write-lock");
  function write(fn) {
    guard();
    mkdirSync(lock);
    try {
      return fn();
    } finally {
      rmdirSync(lock);
    }
  }
  if (!readdirSync(root).length)
    write(() => {
      check(readdirSync(root).length === 1);
      for (const folder of ["screens", "images"]) mkdirSync(join(root, folder));
      writeFileSync(manifest, encode({ format: 1, name }), { flag: "wx" });
    });
  const data = read(manifest, 4096),
    project = JSON.parse(data);
  check(
    project.format === 1 &&
      typeof project.name === "string" &&
      project.name.trim() &&
      project.name.length <= 100,
  );
  function ready() {
    guard();
    check(read(manifest, 4096).equals(data));
    for (const folder of ["screens", "images"]) check(lstatSync(join(root, folder)).isDirectory());
  }
  ready();
  function picture(key) {
    check(image.test(key));
    return join(root, "images", key + ".png");
  }
  function get(key) {
    ready();
    return png(read(picture(key), 30 * 1024 * 1024));
  }
  function put(key, value) {
    return write(() => {
      ready();
      const path = picture(key),
        bytes = png(Buffer.from(value.slice(prefix.length), "base64"));
      check(prefix + bytes.toString("base64") === value);
      if (lstatSync(path, { throwIfNoEntry: false })) return get(key).equals(bytes);
      atomic(path, bytes, () => {
        ready();
        check(!lstatSync(path, { throwIfNoEntry: false }));
      });
      return true;
    });
  }
  function validate(row, id) {
    check(
      screen.test(id) &&
        row.id === id &&
        [0, 1, 2, 3].includes(row.st) &&
        Array.isArray(row.approved) &&
        row.v === row.approved.length + (row.st === 3 ? 0 : 1) &&
        row.v > 0,
    );
    for (const d of [row.d, ...row.approved]) {
      check(
        d.id === id &&
          [
            "title",
            "owner",
            "purpose",
            "permission",
            "event",
            "when",
            "success",
            "fail",
            "test",
            "to",
            "note",
            "answer",
          ].every((k) => typeof d[k] === "string"),
      );
      check(
        Array.isArray(d.fields) &&
          d.fields.every((f) => Array.isArray(f) && f.length === 5 && f.every((x) => typeof x === "string")),
      );
      check(new Set(d.fields.map((f) => f[0])).size === d.fields.length);
      check(d.pages === undefined || Array.isArray(d.pages));
      for (const p of d.pages || []) {
        check(
          p.boxes &&
            typeof p.boxes === "object" &&
            !Array.isArray(p.boxes) &&
            Object.values(p.boxes).every(
              (b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite),
            ),
        );
        const bytes = get(p.key);
        check(bytes.readUInt32BE(16) === p.w && bytes.readUInt32BE(20) === p.h);
      }
    }
  }
  function load(id) {
    check(screen.test(id));
    const path = join(root, "screens", id + ".json");
    if (!lstatSync(path, { throwIfNoEntry: false })) return null;
    const bytes = read(path, 32 * 1024 * 1024),
      row = JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes));
    validate(row, id);
    return { ...row, rev: hash(bytes) };
  }
  function all() {
    ready();
    return readdirSync(join(root, "screens"))
      .sort()
      .filter((x) => x.endsWith(".json"))
      .map((x) => load(x.slice(0, -5)));
  }
  function save({ rev = 0, id, d, st, v, approved }) {
    return write(() => {
      ready();
      const current = load(id);
      if ((current?.rev ?? 0) !== rev) return { current };
      const next = { id, st, v, approved, d };
      validate(next, id);
      const body = encode(next);
      check(Buffer.byteLength(body) <= 32 * 1024 * 1024);
      if (current && isDeepStrictEqual(current, { ...next, rev: current.rev })) return { row: current };
      atomic(join(root, "screens", id + ".json"), body, () => {
        ready();
        check((load(id)?.rev ?? 0) === rev);
      });
      return { row: { ...next, rev: hash(body) } };
    });
  }
  return {
    name: project.name,
    all,
    get: (key) => ({ value: prefix + get(key).toString("base64") }),
    put,
    save,
  };
}
