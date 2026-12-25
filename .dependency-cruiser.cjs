const viewer = "^apps/viewer/src/";
const core = "^packages/core/src/";
module.exports = {
  forbidden: [
    {
      name: "no-cycles",
      severity: "error",
      from: {},
      to: { circular: true, dependencyTypesNot: ["type-only"] },
    },
    {
      name: "core-is-independent",
      severity: "error",
      from: { path: core },
      to: { path: "^(apps/|packages/(cli|vscode)/)" },
    },
    {
      name: "core-public-api-only",
      severity: "error",
      from: { path: [viewer, "^packages/(cli|vscode)/src/"] },
      to: {
        path: "^packages/core/(src/|dist/(?!index[.]js$|runtime[.]js$|node[.]js$|schema/screen[.]schema[.]json$))",
      },
    },
    {
      name: "no-app-coupling",
      severity: "error",
      from: { path: viewer },
      to: { path: "^(apps/docs/|packages/cli/)" },
    },
    {
      name: "cli-has-no-ui",
      severity: "error",
      from: { path: "^packages/cli/src/" },
      to: { path: "^apps/" },
    },
    {
      name: "no-node-in-browser",
      severity: "error",
      from: { path: [viewer, core], pathNot: ["\\.test\\.tsx?$", "^packages/core/src/node\\.ts$"] },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "no-node-entry-in-browser",
      severity: "error",
      from: { path: [viewer, core], pathNot: "\\.test\\.tsx?$" },
      to: { path: "(^|/)core/(src|dist)/node\\.[jt]s$" },
    },
    {
      name: "no-test-imports",
      severity: "error",
      from: { path: "/src/", pathNot: "\\.test\\.tsx?$" },
      to: { path: "/test/|\\.test\\.tsx?$" },
    },
    { name: "no-unresolved", severity: "error", from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    doNotFollow: { path: "(^|/)(node_modules|dist)/" },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import", "default"] },
  },
};
