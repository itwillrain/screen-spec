#!/usr/bin/env node
import { basename, dirname, resolve as resolvePath } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import type { EvaluationScreen, ProjectScreen, ProjectTestData } from "@screen-spec/core";
import { toViewerIr, type ViewerIr } from "@screen-spec/core/runtime";
import { compileSource, runScreen } from "./compile.js";

function printUsage(): void {
  console.error(`Usage:
  screen-spec compile <file.screen> [--viewer] [--contracts <api.tsv>]
  screen-spec validate <file.screen|file.view.json|fixtures.yaml|components.yaml> [<file.screen|file.view.json|fixtures.yaml|components.yaml> ...] [--contracts <api.tsv>]
  screen-spec trace <file.screen> <events.json> [--contracts <api.tsv>]
  screen-spec testgen <file.screen> [--test-data <fixtures.yaml>] [--contracts <api.tsv>] [--format markdown|csv] [--output <file>]
  screen-spec testgen <file.view.json> [--test-data <fixtures.yaml>] [--format markdown|csv] [--output <file>]
  screen-spec diagnose <file.screen|file.view.json> <eventId> <domain.json>
  screen-spec verify <file.screen|file.view.json> <eventId> <domain.json>
  screen-spec coverage <file.screen|file.view.json> <eventId> <coverage.json> <fixtures.yaml> [<fixtures.yaml> ...]`);
}

interface TestgenOptions {
  screen?: string;
  testData?: string;
  contracts?: string;
  format: "markdown" | "csv";
  output?: string;
}

function parseTestgenOptions(args: string[]): TestgenOptions | undefined {
  const options: TestgenOptions = { format: "markdown" };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--contracts" || arg === "--test-data" || arg === "--format" || arg === "--output") {
      const value = args[i + 1];
      if (!value || value.startsWith("-")) return undefined;
      if (arg === "--contracts") {
        if (options.contracts) return undefined;
        options.contracts = value;
      }
      if (arg === "--test-data") options.testData = value;
      if (arg === "--output") options.output = value;
      if (arg === "--format") {
        if (value !== "markdown" && value !== "csv") return undefined;
        options.format = value;
      }
      i += 1;
    } else if (arg.startsWith("-")) {
      return undefined;
    } else if (!options.screen) {
      options.screen = arg;
    } else {
      return undefined;
    }
  }
  return options.screen ? options : undefined;
}

function compiledScreen(path: string, ir: Parameters<typeof toViewerIr>[0]) {
  const viewer = toViewerIr(ir);
  const dir = dirname(resolvePath(path));
  const name = viewer.program.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  const id = basename(dir) === "screens" ? basename(dirname(dir)) + "-" + name : name;
  return { ...viewer, id };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function fixtureItems(screen: ViewerIr & { id: string }, data: unknown) {
  if (!record(data) || data.screen !== screen.id || !Array.isArray(data.fixtures))
    throw new Error("Expected testData for " + screen.id);
  const ids = new Set<string>();
  const fields = new Set(screen.items.map((item) => item.id));
  for (const fixture of data.fixtures) {
    if (!record(fixture) || typeof fixture.id !== "string" || !fixture.id.trim() || ids.has(fixture.id))
      throw new Error("Invalid or duplicate Fixture ID");
    ids.add(fixture.id);
    const expected = fixture.expected;
    if (
      expected !== undefined &&
      (!record(expected) ||
        (expected.fields !== undefined &&
          (!record(expected.fields) || Object.keys(expected.fields).some((id) => !fields.has(id)))))
    )
      throw new Error("Invalid fixture expectations for " + fixture.id);
  }
  return data;
}

async function runTestgen(args: string[]): Promise<number> {
  const { generateTestItems, testItemsToCsv, testItemsToMarkdown } = await import("@screen-spec/core");
  const options = parseTestgenOptions(args);
  if (!options?.screen || (!options.screen.endsWith(".screen") && options.contracts)) {
    printUsage();
    return 2;
  }
  try {
    let items;
    if (options.screen.endsWith(".screen")) {
      const stdout = compileSource(
        options.screen,
        options.contracts ? ["--contracts", options.contracts] : [],
      );
      if (typeof stdout === "number") return stdout;
      const { screenItems } = await import("./screen-items.js");
      const ir = JSON.parse(stdout);
      items = screenItems(ir);
      if (options.testData) {
        if (ir.format && ir.format !== "composition-v1") {
          printUsage();
          return 2;
        }
        const screen = compiledScreen(options.screen, ir);
        const { parseYaml } = await import("@screen-spec/core");
        const doc = parseYaml(readFileSync(resolvePath(options.testData), "utf8"));
        const data = fixtureItems(screen, record(doc) ? doc.testData : undefined);
        items.push(...generateTestItems({ id: screen.id }, data));
      }
    } else {
      const { resolveDocument } = await import("@screen-spec/core/node");
      const screenDocument = (await resolveDocument(resolvePath(options.screen))) as { screen?: unknown };
      if (!screenDocument.screen) {
        console.error(`✗ ${options.screen} does not contain a screen document`);
        return 1;
      }
      let testData: unknown;
      if (options.testData) {
        const testDataDocument = (await resolveDocument(resolvePath(options.testData))) as {
          testData?: unknown;
        };
        if (!testDataDocument.testData) {
          console.error(`✗ ${options.testData} does not contain a testData document`);
          return 1;
        }
        testData = testDataDocument.testData;
      }
      items = generateTestItems(screenDocument.screen, testData);
    }
    const content = options.format === "csv" ? testItemsToCsv(items) : testItemsToMarkdown(items);
    if (options.output) {
      writeFileSync(resolvePath(options.output), content, "utf8");
      console.error(`✓ wrote ${items.length} test items to ${options.output}`);
    } else {
      process.stdout.write(content);
    }
    return 0;
  } catch (error) {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

async function runEvaluation(args: string[], command: "diagnose" | "verify" | "coverage"): Promise<number> {
  const { diagnoseBranches, calculateBranchCoverage, parseYaml, verifyOperationUnavailable } =
    await import("@screen-spec/core");
  const [path, eventId, domainPath, ...fixturePaths] = args;
  if (
    (command === "coverage" ? args.length < 4 : args.length !== 3) ||
    args.some((arg) => !arg || arg.startsWith("-"))
  ) {
    printUsage();
    return 2;
  }
  try {
    let screen: (EvaluationScreen | ViewerIr) & { id: string };
    if (path.endsWith(".screen")) {
      const stdout = compileSource(path, []);
      if (typeof stdout === "number") return stdout;
      screen = compiledScreen(path, JSON.parse(stdout));
    } else {
      const { validateDocument, resolveDocument } = await import("@screen-spec/core/node");
      const absolutePath = resolvePath(path);
      const validation = await validateDocument(absolutePath);
      if (!validation.valid) {
        for (const issue of validation.issues) console.error(`✗ [${issue.stage}] ${issue.message}`);
        return 1;
      }
      const document = (await resolveDocument(absolutePath)) as {
        screen?: EvaluationScreen & { id: string };
      };
      if (!document.screen) throw new Error("Expected a screen document");
      screen = document.screen;
    }
    const domain: unknown = JSON.parse(readFileSync(resolvePath(domainPath), "utf8"));
    if (command === "coverage") {
      // Fixture の given の明示値だけを読み、Viewer と同じ射影規則で評価する。
      const testData = fixturePaths.map(
        (file) => (parseYaml(readFileSync(resolvePath(file), "utf8")) as { testData?: unknown })?.testData,
      );
      const report = calculateBranchCoverage(screen, eventId, domain, testData);
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      return 0;
    }
    if (command === "verify") {
      const report = verifyOperationUnavailable(screen, eventId, domain);
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      return report.status === "verified" ? 0 : report.status === "counterexample" ? 3 : 4;
    }
    const report = diagnoseBranches(screen, eventId, domain);
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return 0;
  } catch (error) {
    console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

async function runValidate(files: string[]): Promise<number> {
  const { analyzeProject } = await import("@screen-spec/core");
  const { validateDocument, resolveDocument } = await import("@screen-spec/core/node");
  if (files.length === 0) {
    printUsage();
    return 2;
  }
  const options = files.at(-2) === "--contracts" ? files.splice(-2) : [];
  const mixed = files.some((file) => file.endsWith(".screen"));
  if (
    files.some((file) => !file || file.startsWith("-")) ||
    (options.length && (!mixed || !options[1] || options[1].startsWith("-")))
  ) {
    printUsage();
    return 2;
  }
  const project: ProjectScreen[] = [];
  const projectTestData: ProjectTestData[] = [];
  let hadError = false;
  for (const file of files) {
    if (file.endsWith(".screen")) {
      const stdout = compileSource(file, options);
      if (typeof stdout === "number") {
        if (stdout === 2) return 2;
        hadError = true;
        continue;
      }
      try {
        const ir = JSON.parse(stdout);
        if (ir.format && ir.format !== "composition-v1")
          throw new Error("Expected a screen, not a standalone component");
        const { id, items } = compiledScreen(file, ir);
        project.push({ id, screen: { fields: Object.fromEntries(items.map((item) => [item.id, {}])) } });
        console.log(`✓ ${file} is valid`);
      } catch (error) {
        console.error(`✗ ${file}: ${String(error)}`);
        hadError = true;
      }
      continue;
    }
    const result = await validateDocument(resolvePath(file));
    if (result.valid) {
      console.log(`✓ ${file} is valid`);
    } else {
      hadError = true;
      console.error(`✗ ${file} is invalid`);
      for (const issue of result.issues) {
        console.error(`    [${issue.stage}] ${issue.message}`);
      }
    }
    for (const warning of result.warnings) {
      console.warn(`    ⚠ [${warning.stage}] ${warning.message}`);
    }
  }

  // 複数ファイル指定時は画面間の参照を横断検査する
  if (files.length > 1) {
    for (const file of files) {
      if (file.endsWith(".screen")) continue;
      try {
        const doc = (await resolveDocument(resolvePath(file))) as {
          screen?: { id?: unknown };
          testData?: unknown;
        };
        const id = doc?.screen?.id;
        if (typeof id === "string") project.push({ id, screen: doc.screen });
        if (doc.testData !== undefined) projectTestData.push({ testData: doc.testData, source: file });
      } catch {
        // 解決に失敗したファイルは横断検査から除外（個別検証で報告済み）
      }
    }
    if (mixed) {
      const ids = new Set<string>();
      for (const { id } of project) {
        if (ids.has(id)) {
          console.error(`    ✗ [project] 画面ID "${id}" が重複しています。`);
          hadError = true;
        }
        ids.add(id);
      }
    }
    const crossDiagnostics = analyzeProject(project, projectTestData);
    for (const d of crossDiagnostics) {
      if (d.severity === "error") {
        hadError = true;
        console.error(`    ✗ [project] ${d.message}`);
      } else {
        console.warn(`    ⚠ [project] ${d.message}`);
      }
    }
  }

  return hadError ? 1 : 0;
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case "compile":
    case "trace":
      return runScreen(command, rest);
    case "validate":
      if (
        !rest.some((arg) => /\.ya?ml$/.test(arg)) &&
        rest.some((arg) => arg.endsWith(".screen") || arg === "--contracts")
      )
        return runScreen(command, rest);
      return runValidate(rest);
    case "testgen":
      return runTestgen(rest);
    case "diagnose":
    case "verify":
    case "coverage":
      return runEvaluation(rest, command);
    case undefined:
    case "-h":
    case "--help":
      printUsage();
      return command === undefined ? 2 : 0;
    default:
      console.error(`Unknown command: ${command}`);
      printUsage();
      return 2;
  }
}

main().then((code) => {
  process.exitCode = code;
});
