import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { trace } from "./trace.js";

export function runScreen(command: "validate" | "compile" | "trace", args: string[]): number {
  const files = [...args];
  const options: string[] = [];
  if (command !== "trace" && files.at(-2) === "--contracts") options.push(...files.splice(-2));
  const sources = command === "trace" ? files.slice(0, 1) : files;
  if (
    !sources.length ||
    sources.some((file) => !file.endsWith(".screen")) ||
    [...files, ...options.slice(1)].some((file) => !file || file.startsWith("-")) ||
    (command === "compile" && files.length !== 1) ||
    (command === "trace" && files.length !== 2)
  ) {
    console.error("Invalid screen arguments. See screen-spec --help");
    return 2;
  }
  const compiler = process.env.SCREEN_SPEC_COMPILER;
  if (!compiler || !isAbsolute(compiler)) {
    console.error("Set SCREEN_SPEC_COMPILER to the absolute path of the screen-check binary");
    return 2;
  }
  let status = 0;
  for (const source of sources) {
    const result = spawnSync(compiler, [source, "--ir", ...options], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.status !== 0) {
      console.error(result.error?.message ?? (result.stderr.trim() || "screen-check failed"));
      if (result.status !== 1) return 2;
      status = 1;
      continue;
    }
    try {
      const ir = JSON.parse(result.stdout);
      if (command === "trace") {
        const plan: unknown = JSON.parse(readFileSync(files[1], "utf8"));
        console.log(JSON.stringify(trace(ir, plan)));
      } else if (command === "compile") process.stdout.write(result.stdout);
      else console.log("✓ " + source + " is valid");
    } catch (error) {
      console.error(error instanceof SyntaxError ? "Invalid compiler or trace JSON" : String(error));
      return 2;
    }
  }
  return status;
}
