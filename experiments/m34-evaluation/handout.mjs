import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { designHtml, escape } from "./print.mjs";
import { prepare } from "./review.mjs";
import { sourceFor } from "./trace-fixture.mjs";
import { scenarios } from "./scenarios.mjs";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const out = resolve(process.argv[2]);
const rows = scenarios(sourceFor("cart"));
const scope = {
  revision: process.argv[3] ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  entry: "FORMS / 11問 / 設計書と実行記録の静的な読解比較",
  included: Object.fromEntries(
    Object.keys(rows).map((id) => [id, "操作記録 " + id + " の各手と設計書の採点表該当節"]),
  ),
  excluded: {},
};
const questions = prepare(scope)
  .questions.split("\n")
  .filter((line) => /^\|[A-Z]\d\|/.test(line))
  .map((line) => line.split("|").slice(1, 3));
const style = read("r3.css") + read("handout.css");
const states = {
  ready: "編集",
  reviewing: "確認",
  ordering: "送信中",
  checking: "結果確認",
  completed: "完了",
};
const flag = (value) => (value === undefined ? "—" : value ? "○" : "×");
const task =
  "各問は独立しています。椅子の上限は3脚です。回答と根拠の位置を別紙に記録し、判断できない場合は「不明」と記入してください。";
function sheet(title, content) {
  return '<main class="paper"><header>FORMS<span>' + escape(title) + "</span></header>" + content + "</main>";
}
function table(steps) {
  const body = steps
    .map(
      (r, i) =>
        "<tr><td>" +
        (i + 1) +
        "</td><td>" +
        escape(r.label) +
        (r.accepted ? "" : "<br><b>受付拒否</b>") +
        "</td><td>" +
        states[r.state] +
        "</td><td>" +
        r.quantity +
        "</td><td>" +
        (r.total?.toLocaleString("ja-JP") ?? "—") +
        "</td><td>" +
        flag(r.agreed) +
        "</td><td>" +
        flag(r.route) +
        "</td><td>" +
        flag(r.next) +
        "</td><td>" +
        r.orders +
        "</td></tr>",
    )
    .join("");
  return (
    '<div class="scroll"><table><thead><tr><th>手</th><th>操作・応答</th><th>状態</th><th>脚数</th><th>合計（円）</th><th>同意</th><th>搬入</th><th>確認可</th><th>注文数</th></tr></thead><tbody>' +
    body +
    "</tbody></table></div>"
  );
}
function page([id, q]) {
  const steps = rows[id];
  const messages = steps
    .map((row, i) =>
      row.message ? '<p class="notice">' + (i + 1) + "手目　" + escape(row.message) + "</p>" : "",
    )
    .join("");
  return sheet(
    id + "　／　操作記録",
    "<h1>" +
      escape(q) +
      "</h1><p>" +
      task +
      "</p>" +
      table(steps) +
      messages +
      "<footer>○ オン・可能　　× オフ・不可　　— 非表示<br>同意は金額への同意、搬入は搬入経路の確認、確認可は注文確認に進めるかを示します。注文数は送信した注文要求の累計です。受付拒否はその操作や応答を受け付けなかったことを示します。</footer>",
  );
}
mkdirSync(out, { recursive: true });
const write = (name, data) => writeFileSync(resolve(out, name), data, { flag: "wx" });
function doc(content) {
  return (
    '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FORMS｜購入手続き</title><style>' +
    style +
    "</style><body>" +
    content +
    "</body></html>"
  );
}
write("FORMS-records.html", doc(questions.map(page).join("")));
write(
  "FORMS-design.html",
  doc(
    sheet(
      "レビュー課題",
      "<h1>購入手続きの確認</h1><p>" +
        task +
        "</p>" +
        questions.map(([id, q]) => '<p class="q"><b>' + id + "</b>" + escape(q) + "</p>").join(""),
    ) + sheet("画面設計書", '<div class="doc">' + designHtml(read("cart-design.md")) + "</div>"),
  ),
);
write("handout-scope.json", JSON.stringify(scope, null, 2));
