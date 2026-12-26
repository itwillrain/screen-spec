import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { roleDocument, roleIds } from "./project.mjs";

const local = (path) => fileURLToPath(new URL(path, import.meta.url));
export function compileRole(id) {
  if (!roleIds.includes(id)) throw Error("Unknown Role screen");
  const compiler =
    process.env.SCREEN_CHECK ??
    process.env.SCREEN_SPEC_COMPILER ??
    local(
      "../../../crates/screen-model/target/debug/screen-check" + (process.platform === "win32" ? ".exe" : ""),
    );
  const file = local(id + ".screen");
  const source = readFileSync(file, "utf8");
  const ir = JSON.parse(
    execFileSync(compiler, [file, "--ir", "--contracts", local("contracts.tsv")], { encoding: "utf8" }),
  );
  if (ir.version !== 1 || readFileSync(file, "utf8") !== source)
    throw Error("Invalid Role compilation: " + id);
  const revision = createHash("sha256").update(source).digest("hex").slice(0, 16);
  const example = {
    id,
    kind: "role",
    title: ir.title,
    path: "examples/pages/permissions/" + id + ".screen",
    source,
    revision,
    ir,
  };
  return { example, document: roleDocument(id, ir) };
}
