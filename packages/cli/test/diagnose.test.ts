import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const fixture = (name: string) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));

it("CLIで分岐の隠蔽とNo Matchを機械可読な形式で確認する", () => {
  const result = spawnSync(
    process.execPath,
    [cli, "diagnose", fixture("overlap.view.json"), "edit", fixture("overlap.domain.json")],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    exhaustive: true,
    noMatchExample: { fields: { role: "viewer" } },
    branches: [
      { id: "editable", status: "selectable" },
      { id: "admin", status: "shadowed", shadowedExample: { by: "editable" } },
    ],
  });
});

it("存在しない Event と引数不足を診断成功扱いしない", () => {
  const file = fixture("overlap.view.json");
  const domain = fixture("overlap.domain.json");
  const invalid = spawnSync(process.execPath, [cli, "diagnose", file, "missing", domain], {
    encoding: "utf8",
  });
  expect(invalid.status).toBe(1);
  expect(invalid.stderr).toContain("not a Branched Event");
  expect(invalid.stdout).toBe("");
  const usage = spawnSync(process.execPath, [cli, "diagnose", file], { encoding: "utf8" });
  expect(usage.status).toBe(2);
  expect(usage.stdout).toBe("");
});

it("旧画面はvalidateとtestgenのどちらからも読み込まない", () => {
  const root = mkdtempSync(join(tmpdir(), "retired-"));
  try {
    const input = join(root, "renamed.yaml");
    writeFileSync(input, 'specVersion: "0.1"\nscreen: {id: old, name: Old}\n');
    for (const command of ["validate", "testgen"]) {
      const result = spawnSync(process.execPath, [cli, command, input], { encoding: "utf8" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("画面YAMLは廃止");
      expect(result.stdout).toBe("");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
