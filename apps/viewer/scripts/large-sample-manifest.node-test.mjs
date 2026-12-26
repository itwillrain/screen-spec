import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { discoverSpecFiles } from "./copy-specs.mjs";

test("YAML manifest excludes compiled admin sources and keeps all Yabane fixtures", () => {
  const root = join(import.meta.dirname, "../../../examples");
  const { screens, testData } = discoverSpecFiles(root);
  for (const name of ["role-list", "role-detail"])
    assert.ok(existsSync(join(root, "pages", "permissions", name + ".screen")));
  assert.ok(existsSync(join(root, "pages/audit/log.screen")));
  for (const name of ["list", "detail", "edit"])
    assert.ok(existsSync(join(root, "pages/notifications", name + ".screen")));
  for (const name of ["list", "edit"]) assert.ok(existsSync(join(root, "pages/users", name + ".screen")));
  assert.deepEqual(screens, []);
  assert.ok(testData.includes("yabane/exchange.fixtures.yaml"));
  assert.ok(testData.includes("yabane/matrix.fixtures.yaml"));
  assert.ok(testData.includes("yabane/weekly.fixtures.yaml"));
});
