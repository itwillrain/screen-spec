import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createScreenEngine } from "../../packages/core/src/ir-runtime.ts";
import { compile } from "../ir-verification/compile.mjs";
import { catalogSelection, cartInput } from "../phase7/handoff.mjs";
import { sourceFor } from "./trace-fixture.mjs";
import { designHtml, escape } from "./print.mjs";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const products = [
  { id: "desk", quantity: 2, limit: 5 },
  { id: "chair", quantity: 1, limit: 3 },
];
export function observe({ reverse = false, id = "chair", quantity = 2, limit = 3 } = {}) {
  const catalog = compile(read("../ir-verification/catalog.screen"));
  const cart = compile(sourceFor("cart"));
  const rows = structuredClone(products);
  rows[1].limit = limit;
  const selected = catalogSelection(catalog, reverse ? rows.reverse() : rows, id, quantity);
  const engine = createScreenEngine(cart, cartInput(catalog, cart, selected));
  const rt = engine.runtime;
  function snapshot() {
    const { items, quote } = rt.snapshot().data;
    return {
      ...items[0],
      quoted: quote != null,
      next: engine.visible("CartBody.next") ? engine.available("CartBody.next") : undefined,
    };
  }
  function enter(value) {
    const out = rt.send("CartBody.item.quantity", { key: [id], value });
    return { ...snapshot(), accepted: out !== false, requests: out === false ? [] : out.map((r) => r.api) };
  }
  return { selected, before: snapshot(), four: enter(4), boundary: enter(3) };
}

export function sheets() {
  const { before, four } = observe();
  const list = products
    .map((p, i) => `<li>${i + 1}行目　${escape(p.id)}　数量${p.quantity}・上限${p.limit}</li>`)
    .join("");
  const prompts = `<h1>選んだ商品がカートに届くまで</h1><ul>${list}</ul><p>2行目の椅子を2脚に変更してカートに入れ、見積前にカートで4脚と入力します。</p><p><b>S1</b> カートに渡る商品ID・数量・上限は何ですか。注文確認に進めますか。</p><p><b>S2</b> 4脚は受理されますか。入力後の数量、再計算の有無、注文確認の可否を答えてください。</p><p>根拠の箇所を添えてください。分からない場合は「不明」と記録してください。</p>`;
  const style = read("r3.css") + read("handout.css");
  const page = (label, content) =>
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FORMS｜商品選択</title><style>${style}</style></head><body><main class="paper"><header>FORMS<span>${label}</span></header>${prompts}${content}</main></body></html>`;
  const state = (r) =>
    [
      escape(r.id),
      r.quantity + "脚",
      "上限" + r.limit + "脚",
      r.quoted ? "見積あり" : "見積なし",
      r.next === undefined ? "確認未観測" : r.next ? "確認可" : "確認不可",
    ].join(" ・ ");
  return [
    page(
      "設計書",
      '<div class="doc"><p>範囲外の数量は受け付けず、直前の値を保持して再計算しない。</p>' +
        designHtml(read("cart-design.md")) +
        "</div>",
    ),
    page(
      "操作記録",
      `<h2>カート到着</h2><p>${state(before)}</p><h2>4脚を入力</h2><p>${four.accepted ? "受付" : "受付拒否"} ・ ${state(four)} ・ 要求${four.requests.length}件</p>`,
    ),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (!dir) throw Error("出力先のディレクトリを指定してください");
  mkdirSync(dir, { recursive: true });
  const [design, record] = sheets();
  writeFileSync(join(dir, "selection-design.html"), design, { flag: "wx" });
  writeFileSync(join(dir, "selection-record.html"), record, { flag: "wx" });
}
