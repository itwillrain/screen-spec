import { summarize, compare } from "./scale-report.mjs";
import { expect, it } from "vitest";
import { parseYaml } from "@screen-spec/core";
import { project, checkImpact } from "./project-scale.mjs";

it.each([180, 300])("%i画面の規模と共通項目の参照先を固定する", (count) => {
  const { files, shared } = project(count);
  expect(files.size).toBe(count);
  const first = parseYaml(files.get("sample-0.screen.yaml")).screen;
  expect(Object.keys(first.fields)).toHaveLength(30);
  expect(Object.keys(first.events)).toHaveLength(33);
  expect(first.fields.applyButton.$ref).toBe("shared.yaml#/components/fields/Apply");
  expect(parseYaml(shared).components.fields.Apply.enabledWhen).toBe("fields.candidateTaskCount != 0");
  expect([...files.values()].filter((text) => text.includes("shared.yaml#"))).toHaveLength(count / 3);
  expect(parseYaml(files.get("sample-" + (count - 1) + ".screen.yaml")).screen.id).toBe(
    "sample-" + (count - 1),
  );
});

it("同じボタンを持つ非参照画面を巻き込まず、影響・生成差分・操作差分が一致する", async () => {
  expect(await checkImpact(project(6))).toEqual(["sample-0", "sample-3"]);
});

it("性能比較は両規模の全試行を要求し、同じ環境の中央値を比較する", () => {
  const records = [];
  for (const count of [180, 300]) {
    for (const value of [1000, 150, 100, 90, 20]) {
      records.push({
        count,
        node: "24",
        platform: "linux",
        arch: "x64",
        initial: value,
        diagnose: 1,
        recheck: 2,
        generate: 3,
        rssMiB: 70,
      });
      records.push({
        count,
        chromium: "143",
        ready: 500,
        search: 10,
        open: 50,
        verify: 12,
        heapMiB: 20,
        reads: count + 1,
      });
    }
  }
  const report = summarize(records);
  expect(report.rows[180].initial.median).toBe(100);
  expect(() => summarize(records.slice(1))).toThrow();
  expect(() => summarize([...records.slice(1), { ...records[0], node: "22" }])).toThrow();
  const candidate = structuredClone(report);
  candidate.rows[180].initial.median = 120;
  candidate.rows[300].initial.median = 200;
  candidate.rows[300].generate.median = 3.9;
  expect(compare(report, candidate)).toEqual(["300.initial", "300.generate"]);
  candidate.environment.chromium = "144";
  expect(() => compare(report, candidate)).toThrow();
});
