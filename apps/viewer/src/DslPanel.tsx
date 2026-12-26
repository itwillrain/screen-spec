import { generateTestItems, type ProjectTestData } from "@screen-spec/core";
import { toViewerIr } from "@screen-spec/core/runtime";
import { memo, useState } from "react";
import { Integrated } from "../experiments/dsl-review/integrated";
import { SourceButton, SourceDialog, useReviewLocation } from "../experiments/dsl-review/navigation";
import type { DslScreen } from "./dsl-directory";
import "../experiments/dsl-review/review.css";

export default function DslPanel({ screen, documents }: { screen: DslScreen; documents: ProjectTestData[] }) {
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
      <FixtureList screen={screen} documents={documents} />
      <details>
        <summary>コンパイル元を確認</summary>
        <pre>{screen.source}</pre>
      </details>
    </div>
  );
}

const FixtureList = memo(function FixtureList({
  screen,
  documents,
}: {
  screen: DslScreen;
  documents: ProjectTestData[];
}) {
  const fixtures = documents.flatMap(({ testData, source }) => {
    if (!testData || typeof testData !== "object" || !("screen" in testData) || testData.screen !== screen.id)
      return [];
    return generateTestItems({ id: screen.id }, testData)
      .filter((item) => item.category === "fixture")
      .map((item) => ({ item, source }));
  });
  if (!fixtures.length) return null;
  const lines = new Map(toViewerIr(screen.ir).items.map((item) => [item.id, item.line]));
  return (
    <details className="fixtures">
      <summary>初期表示の期待値 · {fixtures.length}件</summary>
      <p>Fixtureに記載された期待値です。現在の操作結果とは独立しています。</p>
      {fixtures.map(({ item, source }, index) => (
        <section key={index} data-fixture={item.fixtureId}>
          <h3>{item.title}</h3>
          <code>
            {source} · {item.fixtureId}
          </code>
          <p>{item.expected}</p>
          {Object.keys(item.expectedFields ?? {}).map((id) => {
            const line = lines.get(id);
            return line ? (
              <SourceButton key={id} name={screen.kind} example={screen} line={line} label={id + " の定義"} />
            ) : (
              <p key={id}>定義を特定できません · {id}</p>
            );
          })}
        </section>
      ))}
    </details>
  );
});
