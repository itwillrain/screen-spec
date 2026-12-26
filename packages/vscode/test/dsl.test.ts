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
    const cart = screens.get("Cart")!;
    const model = await service.inspect(cart);
    for (const [needle, offset, decl] of [
      ["pending -> ordering", "ordering", "reviewing, ordering"],
      ["failure PRICE_CHANGED -> ready", "ready", "initial ready"],
      ["!recalculate.pending", "recalculate", "action recalculate"],
      ["quote.total", "total", "total money"],
      ["run recalculate", "recalculate", "action recalculate"],
      ["change -> recalculate", "recalculate", "action recalculate"],
    ]) {
      expect(model.definition(cart.indexOf(needle) + needle.indexOf(offset))?.start, needle).toEqual(
        cart.indexOf(decl) + decl.indexOf(offset),
      );
    }
    const stock = screens.get("Stock")!;
    const row = await service.inspect(stock);
    for (const [ref, decl] of [
      ["item.stock = result", "item: Product"],
      ["item.id)", "item: Product"],
      ["item.stock\n", "item in items"],
    ]) {
      expect(stock.indexOf(ref)).toBeGreaterThan(0);
      expect(row.definition(stock.indexOf(ref))?.start, ref).toBe(stock.indexOf(decl));
    }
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

const shop = `screen Shop "状態 🛒" {
  model Product { id string amount int }
  model Other { amount int }
  data { items Product[] selected Product? }
  draft { agreed bool = false }
  state { initial ready, checking, done }
  rules {
    stocked "在庫" = items.all(row => row.amount > 0)
    canBuy = agreed && stocked
  }
  group panel when ready {
    repeat item in items key item.id {
      label amount "金額" = item.amount
      button buy "購入" -> submit(item) when canBuy
    }
  }
  action submit(item: Product): ready, checking -> done require canBuy
  action reset: done -> ready
}`;
it("遷移元・遷移先を操作と区別し、条件と式の名前を移動先に結びつける", async () => {
  const service = new DslService(dir + "dist");
  try {
    const doc = await service.inspect(shop);
    expect(doc.issue).toBeUndefined();
    const span = (at: number, length: number) => ({ start: at, end: at + length });
    const go = (needle: string, within: string, decl: string) => {
      const start = shop.indexOf(needle) + needle.indexOf(within);
      const target = shop.indexOf(decl) + decl.indexOf(within);
      expect(doc.definition(start + 1), needle).toEqual(span(target, within.length));
    };
    go("-> done require", "done", "checking, done");
    go("ready, checking ->", "checking", "ready, checking, done");
    go("when ready", "ready", "initial ready");
    go("require canBuy", "canBuy", "canBuy =");
    go("agreed &&", "agreed", "agreed bool");
    go("&& stocked", "stocked", 'stocked "在庫');
    go("item.amount", "amount", "amount int");
    go("item.amount", "item", "repeat item");
    go("row.amount", "row", "all(row");
    go("row.amount", "amount", "amount int");
    expect(doc.completions(shop.indexOf("items.all") + 6)).toEqual(["empty", "all", "any"]);
    expect(doc.definition(shop.indexOf("items.all") + 6)).toBeUndefined();
    go("-> submit", "submit", "action submit");
    expect(doc.completions(shop.indexOf("-> done") + 3)).toEqual(["ready", "checking", "done"]);
    expect(doc.completions(shop.indexOf("item.amount") + 5)).toEqual(["id", "amount"]);
    expect(doc.completions(shop.indexOf("require canBuy") + 8)).toEqual(
      expect.arrayContaining(["agreed", "canBuy", "ready"]),
    );
    expect(doc.completions(shop.indexOf("require canBuy") + 8)).not.toContain("item");
    expect(doc.completions(shop.indexOf("submit(item)") + 7)).toEqual(["item"]);
    expect(doc.completions(shop.indexOf("when ready") + 5)).not.toContain("item");
    expect(doc.completions(shop.indexOf("when ready") + 5)).not.toContain("row");
    expect(doc.definition(shop.indexOf("金額"))).toBeUndefined();
  } finally {
    service.dispose();
  }
});
it("編集中に候補を出してもコメント・文字列・不明なメンバーへは移動しない", async () => {
  const service = new DslService(dir + "dist");
  try {
    for (const [from, to, want] of [
      ["-> done require", "->  require", "checking"],
      ["require canBuy", "require ", "stocked"],
      ["item.amount", "item.", "amount"],
      ["ready, checking ->", "ready, ch ->", "checking"],
    ]) {
      const body = shop.replace(from, to);
      const at = shop.indexOf(from) + to.split(/ require| ->/)[0].trimEnd().length;
      const model = await service.inspect(body);
      expect(model.completions(at), to).toContain(want);
    }
    const body =
      shop.replace("金額", "when ready").replace("item.amount", "missing.amount") + " // when ready";
    const model = await service.inspect(body);
    expect(model.definition(body.indexOf("missing.amount") + 9)).toBeUndefined();
    expect(model.completions(body.indexOf('when ready"') + 6)).toEqual([]);
    expect(model.completions(body.length)).toEqual([]);
  } finally {
    service.dispose();
  }
});

it("入力・比較・代入・操作引数の期待型で絞り、メンバーの型も見る", async () => {
  const service = new DslService(dir + "dist");
  const text = `screen Types "型" {
 model Product { id string price money stock int active bool }
 data { product Product items Product[] }
 draft { count int extra int enabled bool title string }
 state { initial ready, done }
 rules { ok = enabled && count > extra }
 number n "数" bind count
 text t "名前" bind title
 checkbox b "可" bind enabled
 money m "額" = product.price
 button buy "購入" -> submit(count, title) when product.active
 action submit(n: int, s: string): ready require ok { count = n }
 }`;
  try {
    const model = await service.inspect(text);
    expect(model.issue).toBeUndefined();
    const choices = (str: string) => {
      const plain = str.replace("|", "");
      expect(text).toContain(plain);
      return model.completions(text.indexOf(plain) + str.indexOf("|"));
    };
    for (const str of ["bind |count", "&& |count", "count > |extra", "submit(|count"])
      expect(choices(str)).toEqual(["count", "extra"]);
    for (const str of ["bind |title", "count, |title"]) expect(choices(str)).toEqual(["title"]);
    expect(choices("bind |enabled")).toEqual(["enabled"]);
    expect(choices("product.|price")).toEqual(["price"]);
    expect(choices("product.|active")).toEqual(["active"]);
    expect(choices("count = |n")).toEqual(["n", "count", "extra"]);
    expect(choices("require |ok")).not.toContain("title");
    expect(choices("require |ok")).toContain("ready");
  } finally {
    service.dispose();
  }
});

it("call の操作名だけを外部参照として扱う", async () => {
  const service = new DslService(dir + "dist");
  try {
    const text = '// call Store.quote()\nshow "call Store.quote()"\nwhen Store.quote()\ncall Store.quote()';
    const doc = await service.inspect(text);
    expect([...text.matchAll(/quote/g)].map((m) => doc.callAt(m.index))).toEqual([
      undefined,
      undefined,
      undefined,
      "Store.quote",
    ]);
  } finally {
    service.dispose();
  }
});

it("コロン付きのモデル・配列・下書きでも型補完と参照先を保つ", async () => {
  const service = new DslService(dir + "dist");
  try {
    const text = shop
      .replace("id string amount int", "id: string amount: int")
      .replace("items Product[] selected Product?", "items: Product[] selected: Product?")
      .replace("agreed bool", "agreed: bool");
    const doc = await service.inspect(text);
    expect(doc.issue).toBeUndefined();
    const at = text.indexOf("item.amount") + 5;
    expect(doc.completions(at)).toEqual(["id", "amount"]);
    expect(doc.definition(at)).toMatchObject({ start: text.indexOf("amount: int") });
    expect(doc.definition(text.indexOf("agreed &&"))).toMatchObject({ start: text.indexOf("agreed: bool") });
    expect(doc.completions(text.indexOf("submit(item)") + 7)).toEqual(["item"]);
  } finally {
    service.dispose();
  }
});

it("統合画面の補完と定義移動はフローと行のスコープを守る", async () => {
  const service = new DslService(dir + "dist");
  try {
    const examples = readFileSync(
      new URL("../../../docs/domain/composition-syntax.md", import.meta.url),
      "utf8",
    )
      .split("```text")
      .slice(1, 3)
      .map((s) => s.split("```")[0].replaceAll("\r\n", "\n").replaceAll("\n", "\r\n"));
    for (const [index, prefix, choices, definition] of [
      [0, "reset candidate, ", ["count", "error"], "count = 0"],
      [0, "copy candidate, ", ["count", "error"], "count = 0"],
      [0, "importCsv.received.", ["candidate", "count", "error"], "count = 0"],
      [0, "when importCsv.", ["hasTasks"], "hasTasks ="],
      [0, "-> importCsv.", ["apply"], "apply from"],
      [0, "importCsv.apply(", ["replaceExisting"], "replaceExisting: bool"],
      [1, "bind cell.", ["override"], "override: percent"],
      [1, "display cell.", ["standard", "override", "shown", "effective"], "shown ="],
      [1, "-> apply", ["applyPlan"], "applyPlan:"],
      [1, "apply assignments", ["assignments"], "assignments key"],
    ] as const) {
      const text = examples[index];
      const at = text.indexOf(prefix) + prefix.length;
      const doc = await service.inspect(text);
      expect(doc.issue).toBeUndefined();
      expect(doc.completions(at)).toEqual(choices);
      expect(doc.definition(at)).toMatchObject({ start: text.indexOf(definition) });
    }
    const bad = examples[1].replace("cell.override", "cell.wrong");
    const doc = await service.inspect(bad);
    expect(doc.issue?.start).toBe(bad.indexOf("wrong"));
    expect(doc.completions(bad.indexOf("wrong") + 2)).toEqual(["override"]);
    expect(doc.completions(bad.indexOf("稼働率"))).toEqual([]);
  } finally {
    service.dispose();
  }
});
