#!/usr/bin/env node
import { resolve as resolvePath } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import type { EvaluationScreen, ProjectScreen, ProjectTestData } from "@screen-spec/core";
import { compileSource, runScreen } from "./compile.js";

function printUsage(): void {
  console.error(`Usage:
  screen-spec compile <file.screen> [--viewer] [--contracts <api.tsv>]
  screen-spec validate <file.screen> [<file.screen> ...] [--contracts <api.tsv>]
  screen-spec trace <file.screen> <events.json> [--contracts <api.tsv>]
  screen-spec validate <file.yaml> [<file.yaml> ...]
  screen-spec testgen <file.screen> [--contracts <api.tsv>] [--format markdown|csv] [--output <file>]
  screen-spec testgen <screen.yaml> [--test-data <fixtures.yaml>] [--format markdown|csv] [--output <file>]
  screen-spec diagnose <screen.yaml> <eventId> <domain.json>
  screen-spec verify <screen.yaml> <eventId> <domain.json>
  screen-spec coverage <screen.yaml> <eventId> <coverage.json> <fixtures.yaml> [<fixtures.yaml> ...]`);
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

async function runTestgen(args: string[]): Promise<number> {
  const { generateTestItems, testItemsToCsv, testItemsToMarkdown } = await import("@screen-spec/core");
  const options = parseTestgenOptions(args);
  if (!options?.screen || (options.screen.endsWith(".screen") ? options.testData : options.contracts)) {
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
      items = screenItems(JSON.parse(stdout));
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
  const { validateDocument, resolveDocument } = await import("@screen-spec/core/node");
  const [path, eventId, domainPath, ...fixturePaths] = args;
  if (
    (command === "coverage" ? args.length < 4 : args.length !== 3) ||
    args.some((arg) => !arg || arg.startsWith("-"))
  ) {
    printUsage();
    return 2;
  }
  try {
    const absolutePath = resolvePath(path);
    const validation = await validateDocument(absolutePath);
    if (!validation.valid) {
      for (const issue of validation.issues) console.error(`✗ [${issue.stage}] ${issue.message}`);
      return 1;
    }
    const document = (await resolveDocument(absolutePath)) as { screen?: EvaluationScreen & { id: string } };
    if (!document.screen) throw new Error("Expected a screen document");
    const domain: unknown = JSON.parse(readFileSync(resolvePath(domainPath), "utf8"));
    if (command === "coverage") {
      // Fixture の given の明示値だけを読み、Viewer と同じ射影規則で評価する。
      const testData = fixturePaths.map(
        (file) => (parseYaml(readFileSync(resolvePath(file), "utf8")) as { testData?: unknown })?.testData,
      );
      const report = calculateBranchCoverage(document.screen, eventId, domain, testData);
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      return 0;
    }
    if (command === "verify") {
      const report = verifyOperationUnavailable(document.screen, eventId, domain);
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      return report.status === "verified" ? 0 : report.status === "counterexample" ? 3 : 4;
    }
    const report = diagnoseBranches(document.screen, eventId, domain);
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
  let hadError = false;
  for (const file of files) {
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
    const project: ProjectScreen[] = [];
    const projectTestData: ProjectTestData[] = [];
    for (const file of files) {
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
      if (rest.some((arg) => arg.endsWith(".screen") || arg === "--contracts"))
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
