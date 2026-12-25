import { readFileSync } from "node:fs";
import { DslService } from "../src/dsl.js";
import { expect, it, vi } from "vitest";
import { dir } from "./analyzer.js";
const source =
  'screen Shop "店" {\r\n  state { initial ready, done }\r\n  // action ignored: ready -> done\r\n  button next "🛒購入" -> checkout\r\n  action checkout: ready -> done\r\n}';
it("Rust の診断位置、入力途中の補完、ボタンから操作への移動を共有する", async () => {
  const service = new DslService(dir + "dist");
  try {
    const model = await service.inspect(source);
    expect(model.issue).toBeUndefined();
    const pos = source.indexOf("checkout");
    expect(model.definition(pos + 1)).toEqual({
      start: source.lastIndexOf("checkout"),
      end: source.lastIndexOf("checkout") + 8,
    });
    expect(model.definition(source.indexOf("done"))).toBeUndefined();
    expect(model.completions(source.indexOf("ignored"))).toEqual([]);
    for (const typed of ["checout", "che", ""]) {
      const bad = await service.inspect(source.replace("checkout", typed));
      if (typed) expect(bad.issue).toMatchObject({ code: "action", start: pos });
      expect(bad.completions(pos + typed.length)).toEqual(["checkout"]);
    }
    expect((await service.inspect(source)).issue).toBeUndefined();
  } finally {
    service.dispose();
  }
});

it("外部操作は名前から推測せず、共通の受入例と診断位置に合わせる", async () => {
  const read = (path: string) =>
    readFileSync(new URL("../../../" + path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const screens = new Map(
    read("docs/domain/action-grammar.md")
      .split("```screen\n")
      .slice(1)
      .map((block) => {
        const text = block.split("\n```")[0];
        return [text.split(" ")[1], text];
      }),
  );
  const cases: { screen: string; edits: [string, string][]; expected: string; at?: string }[] = JSON.parse(
    read("experiments/m34-1/handoff.json"),
  );
  const service = new DslService(dir + "dist");
  try {
    vi.stubEnv("SCREEN_SPEC_EFFECTS", "{}");
    expect((await service.inspect(screens.get("Cart")!)).issue?.code).toBe("api");
    service.dispose();
    vi.stubEnv(
      "SCREEN_SPEC_EFFECTS",
      JSON.stringify({
        "Store.quote": "read",
        "Store.stock": "read",
        "Store.validateCoupon": "read",
        "Store.createOrder": "change",
        "Lab.read": "read",
        "Lab.setPower": "change",
      }),
    );
    for (const { screen, edits, expected, at } of cases) {
      let text = screens.get(screen)!;
      for (const [from, to] of edits) {
        expect(text.split(from)).toHaveLength(2);
        text = text.replace(from, () => to);
      }
      for (const input of [text, text.replaceAll("\n", "\r\n")]) {
        const { issue } = await service.inspect(input);
        expect(issue?.code ?? "accept").toBe(expected);
        if (at) expect(input.slice(issue!.start).startsWith(at)).toBe(true);
      }
    }
  } finally {
    vi.unstubAllEnvs();
    service.dispose();
  }
});
