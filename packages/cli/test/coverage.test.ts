import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const cli = file("../dist/index.js");
const args = [
  cli,
  "coverage",
  file("../../../examples/pages/users/edit.screen.yaml"),
  "edit",
  file("../../../examples/pages/users/edit.edit.coverage.json"),
  file("../../../examples/fixtures/users/edit.fixtures.yaml"),
];

it("引数不足は終了コード2、未知Eventは1", () => {
  expect(spawnSync(process.execPath, args.slice(0, -1)).status).toBe(2);
  const invalid = [...args];
  invalid[3] = "missing";
  expect(spawnSync(process.execPath, invalid).status).toBe(1);
});
