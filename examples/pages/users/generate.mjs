import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compileAdmin } from "../compile.mjs";

// The CLI, fixtures and Node tests resolve external refs relative to these disposable files.
if (!process.env.SCREEN_SPEC_COMPILER && !process.env.SCREEN_CHECK) {
  execFileSync(
    "cargo",
    [
      "build",
      "--manifest-path",
      fileURLToPath(new URL("../../../crates/screen-model/Cargo.toml", import.meta.url)),
      "--bin",
      "screen-check",
      "--locked",
      "--offline",
    ],
    { stdio: "inherit" },
  );
}
for (const name of ["list", "edit"]) {
  const { document } = compileAdmin("user-" + name);
  writeFileSync(new URL(name + ".view.json", import.meta.url), JSON.stringify(document) + "\n");
}
