import { useLayoutEffect, useMemo } from "react";
import type { InvariantVerification } from "@screen-spec/core";
import type { ScreenView, EventView } from "./screen-view";
import { references, verify } from "./verification";
import failed from "../../../examples/yabane/exchange.failed.domain.json";
import preview from "../../../examples/yabane/exchange.apply.coverage.json";
import { TracePlayer } from "./TracePlayer";
import "./verification.css";
import { reviewMemory, useReview } from "./review-memory";
import { isRestoring } from "./navigation";

interface Props {
  screen: ScreenView;
  selected?: string;
  onSelect: (id: string) => void;
  onOpenEvent: (id: string) => void;
  onTests: (id: string) => void;
  onField: (id: string) => void;
}
export default function VerificationPanel(props: Props) {
  const { screen, selected } = props;
  if (selected && !screen.events.some((e) => e.key === selected))
    return <p role="alert">指定された操作 {selected} が見つかりません。操作一覧から選び直してください。</p>;
  const event =
    screen.events.find((e) => e.key === selected) ??
    screen.events.find((e) => e.branches.length) ??
    screen.events[0];
  return <Workbench key={event.key} {...props} event={event} />;
}
const labels = { verified: "すべて操作不可", counterexample: "反例あり", inconclusive: "判定不能" };
const format = (v: unknown) => JSON.stringify(v, null, 2);
const reviews = reviewMemory<{
  text: string;
  report?: InvariantVerification;
  error: string;
  replay: boolean;
  editing: boolean;
}>();
const reasons = {
  "missing-input": "入力が不足しています",
  "type-mismatch": "値の型が一致しません",
  "unsupported-expression": "未対応の条件式です",
  "invalid-expression": "条件式が不正です",
  "unsupported-operation": "未対応の操作です",
  "external-availability": "外部判定の結果が不明です",
};
const failedInput = format(failed);
const previewInput = format(preview.domain);

function inputSummary(text: string) {
  try {
    const domain = JSON.parse(text);
    if (typeof domain?.state !== "string") return;
    const entries = domain.fields && typeof domain.fields === "object" ? Object.entries(domain.fields) : [];
    return {
      state: domain.state as string,
      target: typeof domain.target === "string" ? (domain.target as string) : undefined,
      candidates: entries.slice(0, 6).flatMap(([key, values]) =>
        Array.isArray(values)
          ? [
              {
                key,
                values:
                  values
                    .slice(0, 4)
                    .map((v) => JSON.stringify(v))
                    .join(" / ") + (values.length > 4 ? " …" : ""),
              },
            ]
          : [],
      ),
      more: entries.length > 6,
    };
  } catch {
    return undefined;
  }
}
function Workbench({ screen, event, onSelect, onOpenEvent, onField, onTests }: Props & { event: EventView }) {
  const csv = screen.id === "yabane-exchange" && event.key === "apply";
  const [{ text, report, error, replay, editing }, update] = useReview(reviews, screen, event.key, () => ({
    text: format(
      csv
        ? failed
        : { state: event.from ?? screen.stateMachine?.states.find((s) => s.initial)?.key ?? "", fields: {} },
    ),
    error: "",
    replay: false,
    editing: false,
  }));
  const input = useMemo(() => inputSummary(text), [text]);
  const state = input?.state;
  const target = screen.fields.find((f) => f.key === (input?.target ?? event.target));
  const title = target?.text || target?.label || input?.target || event.key;
  const related = screen.testItems.filter((t) => t.category === "transition" && t.target === event.key);
  const reason = report?.inconclusiveExample?.result;
  const fields = useMemo(() => references(screen, event), [screen, event]);
  const example = report?.counterexample;
  const single = example
    ? format({
        ...example.input,
        target: example.target,
        fields: Object.fromEntries(Object.entries(example.input.fields).map(([k, v]) => [k, [v]])),
      })
    : "";
  function replayExample() {
    const checked = verify(screen, event.key, single);
    if (checked.status === "counterexample") update({ replay: true });
    else update({ error: "反例を再現できません。条件を確認してください。", replay: false });
  }
  useLayoutEffect(() => {
    if (!isRestoring() && new URLSearchParams(location.search).get("event") === event.key)
      document.getElementById("verify-event")?.focus();
  }, [event.key]);
  function edit(next: string, open = editing) {
    update({ text: next, report: undefined, error: "", replay: false, editing: open });
  }
  function run() {
    try {
      update({ report: verify(screen, event.key, text), error: "", replay: false });
    } catch (e) {
      update({
        report: undefined,
        replay: false,
        error: e instanceof Error ? e.message : "入力を確認してください",
        editing: true,
      });
    }
  }
  return (
    <section className="verify">
      <div className="verify-heading">
        <label>
          イベント
          <select id="verify-event" value={event.key} onChange={(e) => onSelect(e.target.value)}>
            {screen.events.map((item) => (
              <option value={item.key} key={item.key}>
                {item.key}
              </option>
            ))}
          </select>
        </label>
        <button id="review-definition" onClick={() => onOpenEvent(event.key)}>
          イベント定義へ ↗
        </button>
        {related.length > 0 && (
          <button id="review-tests" onClick={() => onTests(event.key)}>
            関連テスト（{related.length}件）
          </button>
        )}
      </div>
      <div className="verify-grid">
        <section className="verify-card">
          <h2>検証する問い</h2>
          <p className="verify-question">
            {state ? (
              <>
                状態 <code>{state}</code> で、
              </>
            ) : null}
            指定したすべての入力で「{title}」は操作不可か？
          </p>
          <p>
            操作を開始できるかを調べます。
            {csv ? "候補の消去や計画への反映結果は検査しません。" : "処理の成功や分岐の網羅は検査しません。"}
          </p>
          {csv && (
            <div className="verify-actions">
              <button aria-pressed={text === failedInput} onClick={() => edit(failedInput)}>
                読込失敗
              </button>
              <button aria-pressed={text === previewInput} onClick={() => edit(previewInput)}>
                候補あり・なし
              </button>
            </div>
          )}
          {input && input.candidates.length > 0 && (
            <div className="verify-domain">
              {input.candidates.map(({ key, values }) => (
                <div key={key}>
                  <span>{screen.fields.find((f) => f.key === key)?.label || key}</span>
                  <code>{values}</code>
                </div>
              ))}
              {input.more && <p>残りは入力条件で確認できます。</p>}
            </div>
          )}
          <details open={editing} onToggle={(e) => update({ editing: e.currentTarget.open })}>
            <summary>入力条件を編集</summary>
            <label>
              入力条件（JSON）
              <textarea spellCheck={false} rows={13} value={text} onChange={(e) => edit(e.target.value)} />
            </label>
            <p>
              state に状態名、fields に項目ごとの候補配列を指定します。必要に応じて actor や target
              を追加できます。
            </p>
          </details>
          <button className="verify-run" onClick={run}>
            検証する
          </button>
          {error && <p role="alert">{error}</p>}
        </section>
        <div>
          <section className="verify-card" aria-live="polite">
            <h2>検証結果</h2>
            {!report ? (
              <p className="verify-idle">未検査です。入力条件を確認して「検証する」を押してください。</p>
            ) : (
              <>
                <strong className={"verdict " + report.status}>
                  {!report.exhaustive && !example ? "打ち切り" : labels[report.status]}
                </strong>
                <p>
                  {report.evaluatedInputs} / {report.totalInputs} 件を検査
                  {!report.exhaustive && "（上限で打ち切り）"}
                </p>
                {!report.exhaustive && (
                  <p>未検査 {String(BigInt(report.totalInputs) - BigInt(report.evaluatedInputs))} 件</p>
                )}
                {example && (
                  <p>
                    検査した {report.evaluatedInputs} 通り中 {report.counts.allowed}{" "}
                    通りで操作可能です。「すべて操作不可」という仮説への反例です。仕様の不具合かどうかは期待する動作と照合してください。
                  </p>
                )}
                <dl>
                  {(
                    [
                      ["操作可", report.counts.allowed],
                      ["操作不可", report.counts.denied],
                      ["判定不能", report.counts.inconclusive],
                    ] as const
                  ).map(([label, n]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{n}</dd>
                    </div>
                  ))}
                </dl>
                {reason && (
                  <p>
                    判定できない理由　{reasons[reason.reason]}{" "}
                    {reason.reference && <code>{reason.reference}</code>}
                  </p>
                )}
                {example && (
                  <>
                    <button onClick={replayExample}>反例を再生</button>
                    {replay && (
                      <div className="verify-replay">
                        <p>操作できた最初の入力</p>
                        <details>
                          <summary>反例の入力（JSON）</summary>
                          <pre>{format(example.input)}</pre>
                        </details>
                        <strong>
                          {example.input.state} → {example.eventId} →{" "}
                          {example.result.kind === "selected" ? example.result.to : example.result.kind}
                        </strong>
                        {example.result.kind === "selected" && example.result.branch && (
                          <p>選択された分岐　{example.result.branch}</p>
                        )}
                        <button onClick={() => edit(single, true)}>この入力だけで試す</button>
                      </div>
                    )}
                  </>
                )}
                <details>
                  <summary>CLI形式の結果</summary>
                  <pre>{format(report)}</pre>
                </details>
              </>
            )}
          </section>
          <section className="verify-card">
            <h2>判定の根拠</h2>
            <p>
              開始状態　<code>{event.from ?? "未指定"}</code>
              {event.to && <> → {event.to}</>}
            </p>
            {fields.length > 0 && (
              <>
                <h3>参照する項目</h3>
                {fields.map((f) => (
                  <div key={f.key} className="verify-ref">
                    <button id={"review-field-" + f.key} onClick={() => onField(f.key)}>
                      {f.label} ↗
                    </button>{" "}
                    <code>{f.key}</code>
                    {replay && example && Object.hasOwn(example.input.fields, f.key) && (
                      <p>
                        反例の入力値　<code>{JSON.stringify(example.input.fields[f.key])}</code>
                      </p>
                    )}
                    {f.enabledWhen && (
                      <p>
                        活性条件　<code>{f.enabledWhen}</code>
                      </p>
                    )}
                    {f.visibleWhen && (
                      <p>
                        表示条件　<code>{f.visibleWhen}</code>
                      </p>
                    )}
                  </div>
                ))}
              </>
            )}
            {event.branches.length > 0 && (
              <>
                <h3>分岐の評価順</h3>
                <ol>
                  {event.branches.map((b) => (
                    <li
                      key={b.id}
                      className={
                        replay && example?.result.kind === "selected" && example.result.branch === b.id
                          ? "chosen"
                          : ""
                      }
                    >
                      <strong>{b.id}</strong> → {b.to ?? "遷移先なし"}
                      <br />
                      <code>{b.when ?? (b.otherwise ? "その他" : "条件なし")}</code>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
        </div>
      </div>
      <TracePlayer csv={csv} screen={screen} event={event.key} />
    </section>
  );
}
