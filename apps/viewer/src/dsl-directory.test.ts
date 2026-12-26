import { expect, it } from "vitest";
import { projectDiagnostics, type DslProject } from "./dsl-directory";
import { loadViewerProject } from "./screen-view";

const project: DslProject = {
  items: [{ id: "weekly", title: "週別", kind: "weekly", fields: ["rate"] }],
  screens: {},
};
const data = { screen: "weekly", fixtures: [{ id: "zero", expected: { fields: { rate: 0 } } }] };

it("画面YAMLが0件でも読み込めたFixtureを保持し、別ファイルの失敗を通知する", async () => {
  const files = new Map([
    ["/manifest.json", "[]"],
    ["/test-data-manifest.json", '["weekly.yaml","missing.yaml","broken.yaml"]'],
    ["/weekly.yaml", JSON.stringify({ testData: data })],
    ["/broken.yaml", "testData: ["],
  ]);
  const { screens, projectTestData, unreadable } = await loadViewerProject("https://example.test/", (uri) => {
    const file = files.get(new URL(uri).pathname);
    if (!file) throw new Error(uri);
    return file;
  });
  expect(screens).toHaveLength(0);
  expect(unreadable).toEqual(["missing.yaml", "broken.yaml"]);
  expect(projectTestData).toEqual([{ source: "weekly.yaml", testData: data }]);
  expect(projectDiagnostics(screens, projectTestData, project)).toEqual([]);
  expect(projectDiagnostics(screens, projectTestData).map((d) => d.code)).toEqual([
    "unknown-test-data-screen",
  ]);
});

it("DSLへのFixture参照でも誤記と文書内・文書間の重複を見落とさない", () => {
  const diagnostics = projectDiagnostics(
    [],
    [
      { source: "a.yaml", testData: data },
      {
        source: "b.yaml",
        testData: {
          screen: "weekly",
          fixtures: [
            { id: "zero", expected: { fields: { typo: 0 } }, params: { ghost: 1 } },
            { id: "same" },
            { id: "same" },
          ],
        },
      },
    ],
    project,
  );
  expect(diagnostics.map((d) => d.code).sort()).toEqual([
    "duplicate-fixture-id",
    "duplicate-project-fixture-id",
    "unknown-test-data-field",
    "unknown-test-data-param",
  ]);
  expect(diagnostics.every((d) => d.where === "b.yaml")).toBe(true);
});
