import { generateTestItems, type ProjectTestData } from "@screen-spec/core";
import { prepareButtonObservation, toViewerIr } from "@screen-spec/core/runtime";
import { memo, useMemo, useState, useLayoutEffect } from "react";
import { AuditReview } from "./AuditReview";
import { NotificationReview } from "./NotificationReview";
import { UserReview } from "./UserReview";
import { RoleReview } from "./RoleReview";
import { Matrix } from "./Matrix";
import { Integrated, csvMemory } from "../experiments/dsl-review/integrated";
import {
  replaceFieldLocation,
  SourceButton,
  SourceDialog,
  useReviewLocation,
} from "../experiments/dsl-review/navigation";
import type { DslScreen } from "./dsl-directory";
import "../experiments/dsl-review/review.css";

export default function DslPanel({ screen, documents }: { screen: DslScreen; documents: ProjectTestData[] }) {
  const [reset, setReset] = useState(0);
  const { locate, close } = useReviewLocation([screen.kind], screen.kind);
  const { line, warning } = locate(screen);
  const params = new URLSearchParams(location.search);
  const tab = params.get("tab");
  const editing = params.get("mode") === "edit";
  const field = params.get("field");
  const target =
    field && !editing && !location.hash
      ? toViewerIr(screen.ir).items.find((item) => item.id === field)?.line
      : undefined;
  useLayoutEffect(() => {
    if (target) replaceFieldLocation(screen.kind, screen.revision, target);
  }, [target, screen]);
  return (
    <div className="dsl-review" data-screen={screen.id}>
      <h1>{screen.title}</h1>
      {editing && <code>{screen.path}</code>}
      {editing ? (
        <p role="status">この画面は読み取り専用です。上記のDSLファイルをエディタで編集してください。</p>
      ) : field && !target && !location.hash ? (
        <p role="alert">指定された項目の宣言が見つかりません。{field}</p>
      ) : tab === "problems" ? (
        <p role="status">旧YAMLの診断は利用できません。Fixtureの参照は画面一覧の横断警告で確認できます。</p>
      ) : null}
      <div className="review-meta">
        <p>
          応答は模擬データです。
          {screen.kind === "notification" || screen.kind === "user"
            ? "保存内容はこのタブだけに残ります。実際の配信は行いません。"
            : screen.kind === "csv"
              ? "操作履歴はこのタブでのみ保持し、再読み込みで消去します。"
              : "別の画面に移動すると操作履歴を消去します。"}
        </p>
        <button
          onClick={() => {
            if (screen.kind === "csv") csvMemory(screen, true);
            setReset((n) => n + 1);
          }}
        >
          初期状態に戻す
        </button>
      </div>
      {warning && location.hash !== "#main-content" && <p role="alert">{warning}</p>}
      {screen.kind === "observation" ? (
        <Observation key={reset} screen={screen} />
      ) : screen.kind === "audit" ? (
        <AuditReview key={reset} ir={screen.ir} />
      ) : screen.kind === "notification" ? (
        <NotificationReview key={screen.id + reset} ir={screen.ir} />
      ) : screen.kind === "user" ? (
        <UserReview key={screen.id + reset} screen={screen} />
      ) : screen.kind === "role" ? (
        <RoleReview key={screen.id + reset} ir={screen.ir} />
      ) : screen.kind === "matrix" ? (
        <Matrix key={reset} ir={screen.ir} />
      ) : (
        <Integrated
          memory={screen.kind === "csv" ? csvMemory(screen) : undefined}
          key={reset}
          name={screen.kind}
          ir={screen.ir}
          example={screen}
        />
      )}
      {line !== undefined && <SourceDialog example={screen} line={line} close={close} />}
      <FixtureList screen={screen} documents={documents} />
      <details open={editing || tab === "raw"}>
        <summary>コンパイル元を確認</summary>
        {!editing && <code>{screen.path}</code>}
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
    <details className="fixtures" open={new URLSearchParams(location.search).get("tab") === "tests"}>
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

function Observation({ screen }: { screen: Extract<DslScreen, { kind: "observation" }> }) {
  const [index, setIndex] = useState(0);
  const [sent, setSent] = useState(false);
  const assess = useMemo(() => prepareButtonObservation(screen.ir, screen.button), [screen]);
  const item = screen.observations[index];
  if (!item) return <p role="alert">観測入力がありません。</p>;
  const result = assess(item.values);
  const label = toViewerIr(screen.ir).items.find((view) => view.id === screen.button)?.label;
  const message =
    result.kind === "inconclusive"
      ? "判定不能 · " + result.reference + (result.reason === "missing-input" ? " が未指定" : " の型が不正")
      : result.kind === "denied"
        ? "操作不可"
        : sent
          ? "遷移先 · " + result.to
          : "操作可能";
  return (
    <section aria-label="操作条件">
      <label>
        観測入力
        <select
          value={index}
          onChange={(e) => {
            setIndex(Number(e.target.value));
            setSent(false);
          }}
        >
          {screen.observations.map(({ name }, i) => (
            <option key={i} value={i}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <dl>
        {screen.ir.data.map(({ name }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{Object.hasOwn(item.values, name) ? JSON.stringify(item.values[name]) : "未指定"}</dd>
          </div>
        ))}
      </dl>
      <button disabled={sent || result.kind !== "selected"} onClick={() => setSent(true)}>
        {label ?? screen.button}
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
