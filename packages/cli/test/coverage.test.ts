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

it("実際のuser-editのFixtureは1/2、viewerを追加すると2/2", () => {
  const partial = spawnSync(process.execPath, args, { encoding: "utf8" });
  expect(partial.status, partial.stderr).toBe(0);
  expect(JSON.parse(partial.stdout)).toMatchObject({
    coveredBranches: 1,
    selectableBranches: 2,
    ratio: 0.5,
    domainComplete: true,
    branches: [
      { id: "editable", covered: true },
      { id: "readOnly", covered: false, missingExample: { fields: { role: "viewer" } } },
    ],
  });
  const full = spawnSync(process.execPath, [...args, file("fixtures/viewer-role.fixtures.yaml")], {
    encoding: "utf8",
  });
  expect(full.status, full.stderr).toBe(0);
  expect(JSON.parse(full.stdout)).toMatchObject({ coveredBranches: 2, selectableBranches: 2, ratio: 1 });
});

it("引数不足は終了コード2、未知Eventは1", () => {
  expect(spawnSync(process.execPath, args.slice(0, -1)).status).toBe(2);
  const invalid = [...args];
  invalid[3] = "missing";
  expect(spawnSync(process.execPath, invalid).status).toBe(1);
});
