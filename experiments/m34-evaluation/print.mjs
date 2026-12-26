import { names, steps, values } from "./r3-display.mjs";

export const escape = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function designHtml(text) {
  return text
    .trim()
    .split(/\n\n+/)
    .map((block) => {
      if (block.startsWith("#")) return "<h2>" + escape(block.replace(/^#+ /, "")) + "</h2>";
      if (!block.startsWith("|")) return "<p>" + escape(block).replaceAll("\n", "<br>") + "</p>";
      const rows = block
        .split("\n")
        .filter((_, i) => i !== 1)
        .map((line, i) => {
          const tag = i ? "td" : "th";
          return (
            "<tr>" +
            line
              .slice(1, -1)
              .split("|")
              .map((cell) => "<" + tag + ">" + escape(cell.trim()) + "</" + tag + ">")
              .join("") +
            "</tr>"
          );
        });
      return "<table>" + rows.join("") + "</table>";
    })
    .join("");
}
export function fallback({ question, design, screens }) {
  const heading = "<header>FORMS <span>購入手続き　／　R3</span></header>";
  const task = question
    ? "<h1>" +
      escape(question) +
      "</h1><p>注文確認に進むまでの操作も、資料の根拠とともに回答してください。閲覧版では時間と回答を別に記録してください。</p>"
    : "<h1>数量変更前後の比較</h1><p>見積Aに同意し、搬入経路を確認してから、椅子を2脚から3脚に変更します。</p>";
  if (design) return '<main class="paper doc">' + heading + task + designHtml(design) + "</main>";
  const [base, change] = screens;
  const rows = base.frames.slice(1).map((frame, i) => {
    const a = values(frame),
      b = change && values(change.frames[i + 1]);
    return (
      "<tr><td>" +
      (i + 1) +
      "　" +
      steps[i + 1] +
      "</td>" +
      names
        .map((key) => {
          const value = b && b[key] !== a[key] ? "<mark>" + a[key] + " → " + b[key] + "</mark>" : a[key];
          return "<td>" + value + "</td>";
        })
        .join("") +
      "</tr>"
    );
  });
  const summary = change
    ? "<h2>6手目で購入可否が変わる</h2><p>変更後は新しい金額に同意する前に購入手続きへ進めます。7手目で再び一致するため、最終状態だけでは見落とします。</p>"
    : "<p>椅子2脚、購入上限3脚で開始します。</p>";
  const table =
    "<table><tr><th>操作</th>" +
    names.map((n) => "<th>" + n + "</th>").join("") +
    "</tr>" +
    rows.join("") +
    "</table>";
  return (
    '<main class="paper">' +
    heading +
    task +
    table +
    summary +
    "<p>非表示は、その時点で画面に項目が出ていないことを表します。</p></main>"
  );
}
