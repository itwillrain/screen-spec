import { reviewMemory } from "./review-memory";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { fileURLToPath } from "node:url";
import { it, expect } from "vitest";
import { nodeFileLoader } from "@screen-spec/core/node";
import { buildScreenView, loadAllScreens } from "./screen-view";
import { references, verify } from "./verification";

const path = (name: string) => fileURLToPath(new URL("../../../" + name, import.meta.url));
const view = await buildScreenView(
  new URL("../../../examples/yabane/exchange.screen.yaml", import.meta.url).href,
  nodeFileLoader,
);
it("反映ボタン、活性条件、分岐の参照元を表示順で返す", () => {
  expect(
    references(
      view,
      view.events.find((e) => e.key === "apply")!,
    ).map((f) => f.key),
  ).toEqual(["candidateTaskCount", "replace", "applyButton"]);
});
it.each(["exchange.failed.domain.json", "exchange.apply.coverage.json"])(
  "verify CLI の全結果と一致する %s",
  (file) => {
    const raw = JSON.parse(readFileSync(path("examples/yabane/" + file), "utf8"));
    const config = raw.domain ?? raw;
    const dir = mkdtempSync(join(tmpdir(), "verify-"));
    const domain = join(dir, "domain.json");
    writeFileSync(domain, JSON.stringify(config));
    const result = spawnSync(
      process.execPath,
      [
        path("packages/cli/dist/index.js"),
        "verify",
        path("examples/yabane/exchange.screen.yaml"),
        "apply",
        domain,
      ],
      { encoding: "utf8" },
    );
    rmSync(dir, { recursive: true, force: true });
    expect(result.status).toBe(raw.domain ? 3 : 0);
    expect(JSON.parse(JSON.stringify(verify(view, "apply", JSON.stringify(config))))).toEqual(
      JSON.parse(result.stdout),
    );
  },
);
it("無効な定義と過大な探索を拒否する", () => {
  expect(() => verify({ ...view, valid: false }, "apply", "{}")).toThrow();
  expect(() => verify(view, "apply", '{"state":"failed","fields":{},"maxInputs":100001}')).toThrow();
});

it("画面一覧の1回の読込では同じ文書を再取得せず、次回の読込では更新する", async () => {
  let requests = 0;
  const read = (uri: string) => {
    if (uri.endsWith("/manifest.json")) return '["exchange.screen.yaml"]';
    if (uri.endsWith("manifest.json")) return "[]";
    requests++;
    return readFileSync(path("examples/yabane/exchange.screen.yaml"), "utf8");
  };
  await loadAllScreens("https://example.test/", read);
  expect(requests).toBe(1);
  await loadAllScreens("https://example.test/", read);
  expect(requests).toBe(2);
});

it("同じ画面IDと原文でも解決済みの版が変われば検証結果を再利用しない", () => {
  const memory = reviewMemory<string>();
  memory.write(view, "apply", "result");
  expect(memory.read(view, "apply")).toBe("result");
  expect(memory.read(view, "readFirst")).toBeUndefined();
  expect(memory.read({ ...view, resolvedScreen: { events: {} } }, "apply")).toBeUndefined();
  for (let n = 0; n < 12; n++) memory.write(view, "other" + n, "sample");
  expect(memory.read(view, "apply")).toBeUndefined();
});
