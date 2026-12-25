import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const compiler = resolve(root, "crates/screen-model/target/debug/examples/check_screen");
export const compile = (source) =>
  JSON.parse(execFileSync(compiler, ["--ir"], { input: source, encoding: "utf8", stdio: "pipe" }));

export function cartSource() {
  const doc = readFileSync(resolve(root, "docs/domain/action-grammar.md"), "utf8").replaceAll("\r\n", "\n");
  const match = doc.match(/^```screen\n(screen Cart [\s\S]*?)\n```/m);
  if (!match) throw new Error("Missing Cart example");
  return match[1];
}
