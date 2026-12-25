import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { it, expect } from "vitest";
import { parseYaml } from "@screen-spec/core";
import { nodeFileLoader } from "@screen-spec/core/node";
import { buildScreenView } from "./screen-view";
import { calculateScreenCoverage } from "./branch-coverage-view";

const url = (path: string) => new URL(path, import.meta.url);
const screen = url("../../../examples/pages/users/edit.screen.yaml");
const config = url("../../../examples/pages/users/edit.edit.coverage.json");
const fixtures = url("../../../examples/fixtures/users/edit.fixtures.yaml");
const extra = url("../../../packages/cli/test/fixtures/viewer-role.fixtures.yaml");
const cli = fileURLToPath(url("../../../packages/cli/dist/index.js"));

// CLIとViewerは同じCoreを使うため、両者の一致に加えて分岐の期待値も独立に検証する。
it.each([
  {
    paths: [fixtures],
    expected: {
      coveredBranches: 1,
      selectableBranches: 2,
      ratio: 0.5,
      domainComplete: true,
      branches: [
        { id: "editable", covered: true },
        { id: "readOnly", covered: false, missingExample: { fields: { role: "viewer" } } },
      ],
    },
  },
  {
    paths: [fixtures, extra],
    expected: { coveredBranches: 2, selectableBranches: 2, ratio: 1 },
  },
])(
  "user-editの分岐網羅は $expected.coveredBranches/2 でCLIとViewerの全結果が一致する",
  async ({ paths, expected }) => {
    const view = await buildScreenView(
      screen.href,
      nodeFileLoader,
      paths.map((path) => ({
        document: parseYaml(readFileSync(path, "utf8")) as NonNullable<
          Parameters<typeof buildScreenView>[2]
        >[number]["document"],
      })),
    );
    const report = calculateScreenCoverage(view, "edit", JSON.parse(readFileSync(config, "utf8")));
    const result = spawnSync(
      process.execPath,
      [
        cli,
        "coverage",
        fileURLToPath(screen),
        "edit",
        fileURLToPath(config),
        ...paths.map((path) => fileURLToPath(path)),
      ],
      { encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
    const cliReport = JSON.parse(result.stdout);
    expect(cliReport).toMatchObject(expected);
    expect(JSON.parse(JSON.stringify(report))).toEqual(cliReport);
    expect(report.ratio).toBe(expected.ratio);
  },
);
