import { useEffect, useMemo, useState } from "react";
import type { InvariantVerification } from "@screen-spec/core";
import type { ScreenView, EventView } from "./screen-view";
import { references, verify } from "./verification";
import failed from "../../../examples/yabane/exchange.failed.domain.json";
import preview from "../../../examples/yabane/exchange.apply.coverage.json";
import { TracePlayer } from "./TracePlayer";
import "./verification.css";

interface Props {
  screen: ScreenView;
  selected?: string;
  onSelect: (id: string) => void;
  onOpenEvent: (id: string) => void;
  onField: (id: string) => void;
}
export default function VerificationPanel(props: Props) {
  const { screen, selected } = props;
  const event =
    screen.events.find((e) => e.key === selected) ??
    screen.events.find((e) => e.branches.length) ??
    screen.events[0];
  return <Workbench key={event.key} {...props} event={event} />;
}
const labels = { verified: "すべて操作不可", counterexample: "反例あり", inconclusive: "判定不能" };
const format = (v: unknown) => JSON.stringify(v, null, 2);
function Workbench({ screen, event, onSelect, onOpenEvent, onField }: Props & { event: EventView }) {
  const csv = screen.id === "yabane-exchange" && event.key === "apply";
  const [text, setText] = useState(() =>
    format(
      csv
        ? failed
        : { state: event.from ?? screen.stateMachine?.states.find((s) => s.initial)?.key ?? "", fields: {} },
    ),
  );
  const [report, setReport] = useState<InvariantVerification>();
  const [error, setError] = useState("");
  const [replay, setReplay] = useState(false);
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
    if (checked.status === "counterexample") setReplay(true);
    else setError("反例を再現できません。条件を確認してください。");
  }
  useEffect(() => {
    if (new URLSearchParams(location.search).get("event") === event.key)
      document.getElementById("verify-event")?.focus();
  }, [event.key]);
  function edit(next: string) {
    setText(next);
    setReport(undefined);
    setError("");
    setReplay(false);
  }
  function run() {
    try {
      setReport(verify(screen, event.key, text));
      setError("");
      setReplay(false);
    } catch (e) {
      setReport(undefined);
      setError(e instanceof Error ? e.message : "入力を確認してください");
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
        {screen.stateMachine && <button onClick={() => onOpenEvent(event.key)}>イベント定義へ ↗</button>}
      </div>
      <div className="verify-grid">
        <section className="verify-card">
          <h2>操作できないことを検証</h2>
          <p>指定した入力のうち、1件でも操作できれば反例です。</p>
          {csv && (
            <div className="verify-actions">
              <button onClick={() => edit(format(failed))}>読込失敗</button>
              <button onClick={() => edit(format(preview.domain))}>候補あり・なし</button>
            </div>
          )}
          <label>
            入力条件（JSON）
            <textarea spellCheck={false} rows={13} value={text} onChange={(e) => edit(e.target.value)} />
          </label>
          <p>
            state に状態名、fields に項目ごとの候補配列を指定します。必要に応じて actor や target
            を追加できます。
          </p>
          <button className="verify-run" onClick={run}>
            検証する
          </button>
          {error && <p role="alert">{error}</p>}
        </section>
        <div>
          <section className="verify-card" aria-live="polite">
            <h2>検証結果</h2>
            {!report ? (
              <p>入力条件を確認して「検証する」を押してください。</p>
            ) : (
              <>
                <strong className={"verdict " + report.status}>{labels[report.status]}</strong>
                <p>
                  {report.evaluatedInputs} / {report.totalInputs} 件を検査
                  {!report.exhaustive && "（上限で打ち切り）"}
                </p>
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
                {report.inconclusiveExample && (
                  <p>
                    判定できない理由　<code>{report.inconclusiveExample.result.reason}</code>
                  </p>
                )}
                {example && (
                  <>
                    <button onClick={replayExample}>反例を再生</button>
                    {replay && (
                      <div className="verify-replay">
                        <p>操作できた最初の入力</p>
                        <pre>{format(example.input)}</pre>
                        <strong>
                          {example.input.state} → {example.eventId} →{" "}
                          {example.result.kind === "selected" ? example.result.to : example.result.kind}
                        </strong>
                        {example.result.kind === "selected" && example.result.branch && (
                          <p>選択された分岐　{example.result.branch}</p>
                        )}
                        <button onClick={() => edit(single)}>この入力だけで試す</button>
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
                    <button onClick={() => onField(f.key)}>{f.label} ↗</button> <code>{f.key}</code>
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
      <TracePlayer csv={csv} />
    </section>
  );
}
