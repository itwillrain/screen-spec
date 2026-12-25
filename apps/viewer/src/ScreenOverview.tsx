import type { ScreenView } from "./screen-view";
import { activation, diagnosticTarget, displayValueOf } from "./overview-model";
import "./overview.css";

interface Props {
  screen: ScreenView;
  onField: (id: string) => void;
  onEvent: (id: string) => void;
  onApi: (id: string) => void;
  onTab: (tab: string) => void;
}

export function ScreenOverview({ screen, onField, onEvent, onApi, onTab }: Props) {
  const states = new Map(screen.stateMachine?.states.map((s) => [s.key, s.name || s.key]));
  const first = screen.stateMachine?.states.find((s) => s.initial);
  const fields = new Map(screen.fields.map((f) => [f.key, f]));
  const initial = screen.events.filter(
    (e) => e.trigger === "load" && (!e.from || e.from === first?.key) && e.expects?.fields.length,
  );
  const fixtures = screen.testItems.filter((item) => item.category === "fixture");
  const stateName = (id?: string) => (id ? (states.get(id) ?? id) : "未指定");
  return (
    <div className="screen-overview">
      <div className="overview-index">
        <span>
          開始状態 <strong>{first ? stateName(first.key) : "未指定"}</strong>
        </span>
        <button onClick={() => onTab("fields")}>
          項目 <b>{fields.size}</b>
        </button>
        {screen.uiInstances.length > 0 && (
          <button onClick={() => onTab("fields")}>
            共通部品 <b>{screen.uiInstances.length}</b>
          </button>
        )}
        {screen.apiBindings.length > 0 && (
          <button onClick={() => onTab("api")}>
            API <b>{screen.apiBindings.length}</b>
          </button>
        )}
        {screen.testItems.length > 0 && (
          <button onClick={() => onTab("tests")}>
            テスト項目 <b>{screen.testItems.length}</b>
          </button>
        )}
        <span className="overview-check">
          診断 <strong>{screen.diagnostics.length}件</strong>
        </span>
      </div>
      {screen.diagnostics.length > 0 && (
        <section className="overview-notices">
          <h2>診断</h2>
          {screen.diagnostics.map((d, i) => {
            const target = diagnosticTarget(screen, d.path);
            const open = () => {
              switch (target.kind) {
                case "field":
                  return onField(target.key);
                case "api":
                  return onApi(target.key);
                case "event":
                  return onEvent(target.key);
                case "source":
                  return onTab("raw");
              }
            };
            return (
              <p key={i}>
                <strong>{d.severity === "error" ? "エラー" : "警告"}</strong> {d.message}{" "}
                <button className="link" onClick={open}>
                  {target.kind === "source" ? "原文" : "定義"}へ <code>{d.path}</code>
                </button>
              </p>
            );
          })}
        </section>
      )}
      {initial.map((event) => (
        <section key={event.key}>
          <h2>初期表示の期待値</h2>
          <div className="table-scroll">
            <table className="fields" aria-label={event.key + " の期待値"}>
              <thead>
                <tr>
                  <th>項目</th>
                  <th>表示値</th>
                  <th>活性</th>
                </tr>
              </thead>
              <tbody>
                {event.expects?.fields.map((f) => (
                  <tr key={f.field}>
                    <td>
                      {fields.has(f.field) ? (
                        <button className="link" onClick={() => onField(f.field)}>
                          {fields.get(f.field)?.label} <code>{f.field}</code>
                        </button>
                      ) : (
                        f.field
                      )}
                    </td>
                    <td>{f.expression ?? displayValueOf(f.value)}</td>
                    <td>{activation(fields.get(f.field)?.type, f.enabled)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">
            <code>{event.key}</code> の定義に基づく期待値です。実行結果や保持値は含みません。
          </p>
        </section>
      ))}
      {initial.length > 0 && fixtures.length > 0 && (
        <section>
          <h2>初期表示のテスト例</h2>
          <ul>
            {fixtures.map((item) => (
              <li key={item.id}>{item.title}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="overview-columns">
        <section>
          <h2>
            操作と状態遷移 <small>{screen.events.length}</small>
          </h2>
          {!screen.events.length && <p className="muted">操作の定義はありません。</p>}
          {screen.events.map((e) => {
            const target = e.target ? fields.get(e.target) : undefined;
            const action = target?.text || target?.label || e.trigger;
            const dest = e.branches.length
              ? e.branches.length + "分岐"
              : e.to
                ? stateName(e.to)
                : e.onSuccess || e.onError
                  ? "応答により決定"
                  : "遷移先未指定";
            return (
              <button
                key={e.key}
                className="overview-entry"
                id={"overview-event-" + e.key}
                aria-label={[action, "操作 " + e.key + " の定義", stateName(e.from), dest]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => (screen.stateMachine ? onEvent(e.key) : onTab("raw"))}
              >
                <span>
                  <strong>{action || e.key}</strong>
                  {action && <code>{e.key}</code>}
                </span>
                <span className="overview-path">
                  {stateName(e.from)} <span aria-hidden="true">→</span> {dest}
                </span>
              </button>
            );
          })}
        </section>
        <section>
          <h2>
            項目定義 <small>{fields.size}</small>
          </h2>
          {screen.fields.map((f) => (
            <button
              className="overview-entry"
              key={f.key}
              id={"overview-field-" + f.key}
              onClick={() => onField(f.key)}
              aria-label={[f.label, f.key].filter(Boolean).join(" ")}
            >
              <span>
                <strong>{f.label}</strong>
                <code>{f.key}</code>
              </span>
              <code>{f.type || "型未指定"}</code>
            </button>
          ))}
          {!fields.size && <p className="muted">個別の項目定義はありません。</p>}
          {screen.uiInstances.length > 0 && (
            <button className="link overview-more" onClick={() => onTab("fields")}>
              共通部品を含む配置を確認 →
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
