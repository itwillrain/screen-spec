import { useState } from "react";
import type { BranchCoverage } from "@screen-spec/core";
import { calculateScreenCoverage } from "./branch-coverage-view";
import { fetchLoader, type EventView, type ScreenView } from "./screen-view";

function emptyConfig(event: EventView | undefined) {
  return JSON.stringify({ domain: { state: event?.from ?? "", fields: {} }, fixtureFields: {} }, null, 2);
}

export function BranchCoveragePanel({
  screen,
  onOpenEvent,
}: {
  screen: ScreenView;
  onOpenEvent: (eventId: string) => void;
}) {
  const events = screen.events.filter((event) => event.branches.length > 0);
  const [eventId, setEventId] = useState(events[0]?.key ?? "");
  const [config, setConfig] = useState(() => emptyConfig(events[0]));
  const [report, setReport] = useState<BranchCoverage>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  if (!screen.valid || events.length === 0) return null;

  function clearResult() {
    setReport(undefined);
    setError("");
  }
  function run() {
    clearResult();
    try {
      setReport(calculateScreenCoverage(screen, eventId, JSON.parse(config)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  async function loadExample() {
    clearResult();
    setLoading(true);
    try {
      // Screenファイルの隣に置いた Event 固有の設定例を必要時のみ取得する。
      const url = new URL(screen.sourceUri);
      url.pathname = url.pathname.replace(/\.screen\.yaml$/, `.${encodeURIComponent(eventId)}.coverage.json`);
      const input = JSON.parse(await fetchLoader(url.href));
      setConfig(JSON.stringify(input, null, 2));
    } catch {
      setError("このEventの設定例を読み込めません。JSONを直接指定してください。");
    } finally {
      setLoading(false);
    }
  }
  return (
    <details className="coverage-panel">
      <summary>分岐網羅率（仕様モデル）</summary>
      <p className="muted">
        Input Domain と Fixture の given から確認します。実装テストの実行率ではありません。
      </p>
      <label className="coverage-label">
        Event
        <select
          value={eventId}
          disabled={loading}
          onChange={(e) => {
            setEventId(e.target.value);
            setConfig(emptyConfig(events.find((event) => event.key === e.target.value)));
            clearResult();
          }}
        >
          {events.map((event) => (
            <option key={event.key} value={event.key}>
              {event.key}
            </option>
          ))}
        </select>
      </label>
      <label className="coverage-label">
        検証設定（CLIと同じJSON）
        <textarea
          rows={10}
          value={config}
          disabled={loading}
          onChange={(e) => {
            setConfig(e.target.value);
            clearResult();
          }}
          spellCheck={false}
        />
      </label>
      <div className="test-export">
        <button type="button" disabled={loading} className="test-export-button" onClick={run}>
          網羅率を計算
        </button>
        <button type="button" disabled={loading} className="link" onClick={loadExample}>
          {loading ? "読み込み中…" : "同梱の設定例を読む"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="badge badge-ng">
          {error}
        </p>
      ) : null}
      {report ? <CoverageResult report={report} onOpenEvent={onOpenEvent} /> : null}
    </details>
  );
}

function CoverageResult({
  report,
  onOpenEvent,
}: {
  report: BranchCoverage;
  onOpenEvent: (eventId: string) => void;
}) {
  const { counts, diagnostics } = report;
  const exceptional = (["denied", "no-match", "inconclusive", "out-of-domain"] as const)
    .map((kind) => report.fixtures.find((fixture) => fixture.result.kind === kind))
    .filter((fixture) => fixture !== undefined);
  return (
    <div aria-live="polite">
      <p>
        <button type="button" className="link" onClick={() => onOpenEvent(report.eventId)}>
          <code>{report.eventId}</code> のEvent詳細
        </button>
      </p>
      <p>
        <strong>
          {report.coveredBranches}/{report.selectableBranches}
        </strong>{" "}
        {report.ratio === null ? "（率なし）" : `（${(report.ratio * 100).toFixed(1)}%）`}
        {" — "}
        {report.domainComplete ? "明示定義域" : "既知の分岐のみ（定義域の診断未確定）"}
      </p>
      <p className="muted">
        定義域の探索: {diagnostics.evaluatedInputs}/{diagnostics.totalInputs} 入力。判定不能:{" "}
        {diagnostics.counts.inconclusive}
      </p>
      <p className="muted">
        Fixture: {report.fixtures.length} 件｜選択 {counts.selected}｜操作不可 {counts.denied}｜No Match{" "}
        {counts.noMatch}｜判定不能 {counts.inconclusive}｜定義域外 {counts.outOfDomain}｜分母未確認の選択{" "}
        {counts.outsideDiagnosed}
      </p>
      {exceptional.length > 0 ? (
        <details>
          <summary>操作不可・No Match・判定不能・定義域外の代表例</summary>
          {exceptional.map((fixture) => (
            <pre key={fixture.result.kind}>{JSON.stringify(fixture, null, 2)}</pre>
          ))}
        </details>
      ) : null}
      <div className="table-scroll">
        <table className="fields">
          <thead>
            <tr>
              <th>Branch</th>
              <th>診断</th>
              <th>確認Fixture</th>
              <th>未確認の入力例（期待値は要レビュー）</th>
            </tr>
          </thead>
          <tbody>
            {report.branches.map((branch) => (
              <tr key={branch.id}>
                <td>
                  <code>{branch.id}</code>
                </td>
                <td>
                  {branch.status}
                  {branch.covered ? " / 確認済み" : branch.status === "selectable" ? " / 未確認" : ""}
                </td>
                <td>{branch.fixtureIds.join(", ") || "—"}</td>
                <td>
                  {branch.missingExample ? <pre>{JSON.stringify(branch.missingExample, null, 2)}</pre> : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
