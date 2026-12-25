import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { ScreenSource, diagnose, reference } from "../src/language.js";
import { workspaceFile } from "../src/workspace.js";

const fixture = new URL("../../../examples/yabane/weekly.screen.yaml", import.meta.url);
const weekly = readFileSync(fixture, "utf8");
const load = (uri: string) => readFileSync(new URL(uri), "utf8");

describe("Screen Spec YAML", () => {
  it("空欄や途中の名前を補完し、同じ画面の定義を返す", () => {
    const text = weekly
      .replace("eventId: applyPlan", "eventId: ")
      .replace("target: applyButton", "target: app");
    const source = new ScreenSource(text);
    expect(source.symbols(text.indexOf("eventId: ") + 9).map((x) => x.name)).toEqual(["applyPlan"]);
    expect(source.symbols(text.indexOf("target: app") + 11).map((x) => x.name)).toEqual([
      "weeklyRate",
      "applyButton",
    ]);
    expect(source.symbols(text.indexOf("weeklyRate,")).map((x) => x.name)).toContain("weeklyRate");
    expect(source.symbols(text.indexOf("週別"))).toEqual([]);
    const def = new ScreenSource(weekly).definition(weekly.lastIndexOf("applyButton"));
    expect(def?.start).toBe(weekly.indexOf("applyButton:"));
  });
  it("式の項目と別ファイルのJSON Pointerを区別する", () => {
    const uri = new URL("../../../examples/pages/users/edit.screen.yaml", import.meta.url);
    const text = load(uri.href);
    const source = new ScreenSource(text);
    expect(source.definition(text.indexOf("fields.role") + 8)?.start).toBe(
      text.indexOf("\n    role:\n      label:") + 5,
    );
    const ref = source.referenceAt(text.indexOf("EmailField"));
    const dest = reference(uri.href, ref!);
    expect(dest?.uri).toBe(new URL("../../components/fields.yaml", uri).href);
    const target = load(dest!.uri);
    expect(new ScreenSource(target).locate(dest!.path)?.start).toBe(target.indexOf("EmailField:"));
    expect(reference(uri.href, "https://example.org/a.yaml")).toBeUndefined();
    expect(reference(uri.href, "./x.yml#/f~1g/~0x")?.path).toEqual(["f/g", "~x"]);
  });
  it("誤記と修正についてCLIと同じ診断を編集位置に返す", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ss-editor-"));
    try {
      const path = join(dir, "weekly.screen.yaml");
      for (const [text, status, typo] of [
        [weekly.replace("eventId: applyPlan", "eventId: badEvent"), 0, "badEvent"],
        [weekly.replace("to: applied", "to: badState"), 1, "badState"],
        [weekly.replace("weeklyRate,", "badField,"), 0, "badField"],
        [weekly, 0, ""],
      ] as const) {
        writeFileSync(path, text);
        const issues = await diagnose(new ScreenSource(text), pathToFileURL(path).href, load);
        const cli = spawnSync(
          process.execPath,
          [fileURLToPath(new URL("../../cli/dist/index.js", import.meta.url)), "validate", path],
          { encoding: "utf8" },
        );
        expect(cli.status).toBe(status);
        expect(issues.map((i) => i.message)).toEqual(
          cli.stderr
            .split("\n")
            .filter((line) => line.includes("["))
            .map((line) => line.trim().replace(/^⚠ /, "")),
        );
        if (typo)
          expect(issues).toContainEqual(
            expect.objectContaining({ start: text.indexOf(typo), warning: status === 0 }),
          );
        else expect(issues).toEqual([]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("ワークスペース外の参照を読まない", async () => {
    const root = fileURLToPath(new URL(".", fixture));
    await expect(workspaceFile(root, fixture.href)).resolves.toBe(fileURLToPath(fixture));
    await expect(workspaceFile(root, new URL("../../package.json", fixture).href)).rejects.toThrow();
    await expect(workspaceFile(root, "https://example.org/x.yaml")).rejects.toThrow();
  });
});
