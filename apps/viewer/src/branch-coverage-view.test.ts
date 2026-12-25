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

it.each([{ paths: [fixtures] }, { paths: [fixtures, extra] }])(
  "CLIとViewerの同じ入力に対する全結果が一致する",
  async ({ paths }) => {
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
    expect(JSON.parse(JSON.stringify(report))).toEqual(JSON.parse(result.stdout));
    expect(report.ratio).toBe(paths.length === 1 ? 0.5 : 1);
  },
);
