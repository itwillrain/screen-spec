import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { SourceDialog } from "../../apps/viewer/experiments/dsl-review/navigation";
import { differences } from "../../apps/viewer/experiments/dsl-review/compare";

const { question, design, screens } = JSON.parse(document.getElementById("data").textContent);
const names = ["合計", "金額への同意", "搬入経路", "購入手続きへ"];
const steps = [
  "カートを開く",
  "見積を依頼",
  "見積Aを受信",
  "金額に同意",
  "搬入経路を確認",
  "数量を3脚に変更",
  "見積Bを受信",
  "金額に同意",
  "購入手続きへ",
];
function values(frame) {
  return Object.fromEntries(
    frame.items.map(({ visible, value, available }, i) => {
      const display = [
        Number(value).toLocaleString("ja-JP") + "円",
        value ? "オン" : "オフ",
        value ? "確認済み" : "未確認",
        available ? "可能" : "不可",
      ][i];
      return [names[i], visible ? display : "非表示"];
    }),
  );
}
function Replay() {
  const [index, setIndex] = useState(0);
  const [dialog, open] = useState(null);
  const [base, change] = screens;
  const rows = base.frames.map((frame, i) =>
    change ? differences(values(frame), values(change.frames[i])) : [],
  );
  const first = rows.findIndex((row) => row.length);
  return (
    <>
      <section className="player">
        <div className="bar">
          <button disabled={!index} onClick={() => setIndex(index - 1)}>
            前へ
          </button>
          <strong aria-live="polite">
            {index} / 8　{steps[index]}
          </strong>
          <button disabled={index === 8} onClick={() => setIndex(index + 1)}>
            次へ
          </button>
        </div>
        <div className="track">
          {steps.map((step, i) => (
            <button
              key={i}
              aria-label={i + "手目"}
              aria-current={i === index ? "step" : undefined}
              onClick={() => setIndex(i)}
            >
              {i}
            </button>
          ))}
        </div>
        {change && (
          <div className="bar">
            <span>
              {rows[index].length
                ? rows[index].map((d) => d.key).join("・") + " に差があります"
                : "この時点の表示は一致"}
            </span>
            {first >= 0 && <button onClick={() => setIndex(first)}>最初の差へ</button>}
          </div>
        )}
      </section>
      <div className="panels">
        {screens.map((screen, i) => {
          const frame = screen.frames[index];
          return (
            <article key={screen.path}>
              <div className="bar">
                <b>{change ? (i ? "変更後" : "変更前") : "カート"}</b>
                <span>{frame.state === "reviewing" ? "注文確認" : "編集中"}</span>
              </div>
              <dl>
                {Object.entries(values(frame)).map(([name, value], j) => (
                  <div key={name} className={rows[index].some((d) => d.key === name) ? "changed" : ""}>
                    <dt>
                      <button
                        className="link"
                        aria-label={name + "の定義"}
                        onClick={() => open({ example: screen, line: screen.definitions[j] })}
                      >
                        {name}
                      </button>
                    </dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {["再計算", "購入条件"].map((label, j) => (
                <button key={label} onClick={() => open({ example: screen, line: screen.actions[j] })}>
                  {label}の定義
                </button>
              ))}
            </article>
          );
        })}
      </div>
      {dialog && <SourceDialog {...dialog} close={() => open(null)} />}
    </>
  );
}
function Design() {
  return (
    <section className="doc">
      {design
        .trim()
        .split(/\n\n+/)
        .map((block, i) => {
          if (block.startsWith("#")) return <h2 key={i}>{block.replace(/^#+ /, "")}</h2>;
          if (!block.startsWith("|")) return <p key={i}>{block}</p>;
          const [head, , ...rows] = block.split("\n").map((row) =>
            row
              .slice(1, -1)
              .split("|")
              .map((c) => c.trim()),
          );
          return (
            <table key={i}>
              <thead>
                <tr>
                  {head.map((cell) => (
                    <th key={cell}>{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row[0]}>
                    {row.map((value, j) => (
                      <td key={j}>{value}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })}
    </section>
  );
}
function Review() {
  const [start, begin] = useState(null);
  const [result, finish] = useState(null);
  if (start === null)
    return (
      <section>
        <h1>購入手続きのレビュー</h1>
        <p>
          椅子2脚、購入上限3脚のカートを確認します。資料を読み、回答と根拠を記入してください。不明な場合は「不明」と記入できます。
        </p>
        <p>開始から回答確定までを計測します。回答は送信・保存されません。</p>
        <button onClick={() => begin(performance.now())}>レビューを開始</button>
      </section>
    );
  if (result)
    return (
      <section>
        <h1>回答を確定しました</h1>
        <p role="status">所要時間　{result.seconds} 秒</p>
        <pre>{result.answer}</pre>
        <p>この画面を評価者に提示してください。閉じると記録は消えます。</p>
      </section>
    );
  return (
    <>
      <h1>{question}</h1>
      <p>注文確認に進むまでの操作も、資料の根拠とともに回答してください。</p>
      {design ? <Design /> : <Replay />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const answer = e.target.elements.answer.value.trim();
          if (answer) finish({ answer, seconds: ((performance.now() - start) / 1000).toFixed(1) });
        }}
      >
        <label>
          回答と根拠
          <textarea name="answer" required rows="4" autoComplete="off" />
        </label>
        <button>回答を確定</button>
      </form>
    </>
  );
}
createRoot(document.getElementById("root")).render(
  <main>
    <header>
      FORMS <span>購入手続き　／　R3</span>
    </header>
    {question ? (
      <Review />
    ) : (
      <>
        <h1>数量変更前後の比較</h1>
        <Replay />
      </>
    )}
  </main>,
);
