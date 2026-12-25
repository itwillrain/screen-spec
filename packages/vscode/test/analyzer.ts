import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { beforeAll } from "vitest";
export const dir = fileURLToPath(new URL("../", import.meta.url));
beforeAll(() => {
  execFileSync(
    "cargo",
    [
      "build",
      "--locked",
      "--offline",
      "--release",
      "--manifest-path",
      "analyzer/Cargo.toml",
      "--target-dir",
      "dist/native",
    ],
    { cwd: dir },
  );
}, 60000);
