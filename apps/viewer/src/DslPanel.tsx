import { useState } from "react";
import { Integrated } from "../experiments/dsl-review/integrated";
import { SourceDialog, useReviewLocation } from "../experiments/dsl-review/navigation";
import type { DslScreen } from "./dsl-directory";
import "../experiments/dsl-review/review.css";

export default function DslPanel({ screen }: { screen: DslScreen }) {
  const [reset, setReset] = useState(0);
  const { locate, close } = useReviewLocation([screen.kind], screen.kind);
  const { line, warning } = locate(screen);
  return (
    <div className="dsl-review" data-screen={screen.id}>
      <header>DSL · 操作と仕様変更の確認</header>
      <h1>{screen.title}</h1>
      <code>{screen.path}</code>
      <p>応答は模擬データです。別の画面に移動すると操作履歴を消去します。</p>
      <button onClick={() => setReset((n) => n + 1)}>初期状態に戻す</button>
      {warning && location.hash !== "#main-content" && <p role="alert">{warning}</p>}
      <Integrated key={reset} name={screen.kind} ir={screen.ir} example={screen} />
      {line !== undefined && <SourceDialog example={screen} line={line} close={close} />}
      <details>
        <summary>コンパイル元を確認</summary>
        <pre>{screen.source}</pre>
      </details>
    </div>
  );
}
