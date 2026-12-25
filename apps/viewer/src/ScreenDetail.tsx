import { ScreenOverview } from "./ScreenOverview";
import { isRestoring, pushLocation } from "./navigation";
import { type ComponentProps, Fragment, useEffect, useState, type KeyboardEvent } from "react";
import { FieldReviewWorkspace } from "./FieldReviewWorkspace";
import { EventFlowDiagram } from "./EventFlowDiagram";
import { CodeHighlight } from "./CodeHighlight";
import { testItemsToCsv, testItemsToMarkdown } from "@screen-spec/core";
import { StateDiagram } from "./StateDiagram";
import { ApiTab } from "./ApiTab";
import { BranchCoveragePanel } from "./BranchCoveragePanel";
import type { AccessControlView, EventOutcomeView, ExpectationView, ScreenView } from "./screen-view";

type Panel = typeof import("./VerificationPanel").default;
function VerificationPanel(props: ComponentProps<Panel>) {
  const [panel, setPanel] = useState<Panel | null>();
  useEffect(() => {
    let active = true;
    import("./VerificationPanel").then(
      ({ default: Component }) => {
        if (active) setPanel(() => Component);
      },
      () => {
        if (active) setPanel(null);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  if (panel === null) return <p role="alert">検証画面を読み込めません。ページを再読み込みしてください。</p>;
  if (!panel) return <p role="status">検証を準備中…</p>;
  const View = panel;
  return <View {...props} />;
}

interface Props {
  screen: ScreenView;
  /** 読み込み済みの画面 id（遷移先がジャンプ可能か判定） */
  screenIds: string[];
  onNavigate: (screenId: string) => void;
  onNavigateField: (screenId: string, fieldId: string) => void;
  onEdit: () => void;
}

function currentTab() {
  const query = new URLSearchParams(location.search);
  if (query.has("tab")) return query.get("tab")!;
  if (["field", "component", "instance", "design"].some((k) => query.has(k))) return "fields";
  if (query.has("event")) return "states";
  if (query.has("api")) return "api";
  return "overview";
}

export function ScreenDetail({ screen, screenIds, onNavigate, onNavigateField, onEdit }: Props) {
  const tabs = [
    { id: "overview", label: "概要", show: true },
    { id: "fields", label: "項目", show: true },
    { id: "params", label: "パラメータ", show: !!screen.params },
    { id: "access", label: "権限", show: !!screen.accessControl },
    { id: "states", label: "状態遷移", show: !!screen.stateMachine },
    { id: "api", label: "API 連携", show: screen.apiBindings.length > 0 || screen.screenData.length > 0 },
    { id: "transitions", label: "画面遷移", show: screen.transitions.length > 0 },
    { id: "tests", label: `テスト項目 (${screen.testItems.length})`, show: screen.testItems.length > 0 },
    { id: "verify", label: "操作検証", show: screen.valid && screen.events.length > 0 },
    { id: "raw", label: "Raw YAML", show: true },
  ].filter((t) => t.show);

  const [tab, setTab] = useState(currentTab);
  const [selectedEvent, setSelectedEvent] = useState(
    () => new URLSearchParams(window.location.search).get("event") ?? undefined,
  );
  const [selectedApi, setSelectedApi] = useState(
    () => new URLSearchParams(window.location.search).get("api") ?? undefined,
  );
  const selectTab = (next: string) => {
    setTab(next);
    setSelectedEvent(undefined);
    setSelectedApi(undefined);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    if (next === "overview")
      for (const key of ["field", "component", "instance", "instanceField", "design"])
        url.searchParams.delete(key);
    url.searchParams.delete("event");
    url.searchParams.delete("api");
    pushLocation(url);
  };
  const openPanel = (next: string) => {
    selectTab(next);
    requestAnimationFrame(() => document.getElementById("panel-" + next)?.focus());
  };
  const active = tabs.some((t) => t.id === tab) ? tab : "fields";
  const showEvent = (eventId: string, destination: "states" | "verify") => {
    setSelectedEvent(eventId);
    setSelectedApi(undefined);
    setTab(destination);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", destination);
    url.searchParams.set("event", eventId);
    url.searchParams.delete("api");
    pushLocation(url);
  };
  const openEvent = (id: string) => showEvent(id, "states");
  const inspect = (id: string) => showEvent(id, "verify");
  const openField = (id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", "fields");
    url.searchParams.set("field", id);
    for (const key of ["event", "api", "component", "instance", "instanceField"])
      url.searchParams.delete(key);
    pushLocation(url);
    setSelectedEvent(undefined);
    setSelectedApi(undefined);
    setTab("fields");
    requestAnimationFrame(() =>
      document.getElementById("field-detail-title")?.focus({ preventScroll: true }),
    );
  };
  const openApi = (apiKey: string) => {
    setSelectedApi(apiKey);
    setSelectedEvent(undefined);
    setTab("api");
    const url = new URL(window.location.href);
    url.searchParams.set("tab", "api");
    url.searchParams.set("api", apiKey);
    url.searchParams.delete("event");
    pushLocation(url);
  };
  useEffect(() => {
    const restoreFromHistory = () => {
      const query = new URLSearchParams(window.location.search);
      setTab(currentTab());
      setSelectedEvent(query.get("event") ?? undefined);
      setSelectedApi(query.get("api") ?? undefined);
    };
    window.addEventListener("popstate", restoreFromHistory);
    return () => window.removeEventListener("popstate", restoreFromHistory);
  }, []);
  useEffect(() => {
    if (isRestoring() || active !== "states" || !selectedEvent) return;
    requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-event-id="` + CSS.escape(selectedEvent) + `"]`);
      card?.scrollIntoView({ block: "start" });
      card?.focus({ preventScroll: true });
    });
  }, [active, selectedEvent]);
  useEffect(() => {
    if (isRestoring() || active !== "api" || !selectedApi) return;
    requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(
        `[data-api-binding="` + CSS.escape(selectedApi) + `"]`,
      );
      card?.scrollIntoView({ block: "start" });
      card?.focus({ preventScroll: true });
    });
  }, [active, selectedApi]);

  const moveTab = (index: number) => {
    const next = tabs[(index + tabs.length) % tabs.length];
    selectTab(next.id);
    requestAnimationFrame(() => document.getElementById(`tab-${next.id}`)?.focus());
  };
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight") moveTab(index + 1);
    else if (event.key === "ArrowLeft") moveTab(index - 1);
    else if (event.key === "Home") moveTab(0);
    else if (event.key === "End") moveTab(tabs.length - 1);
    else return;
    event.preventDefault();
  };
  return (
    <>
      <header className="page-head screen-page-head">
        <div className="screen-title-row">
          <h1>{screen.name}</h1>
          {screen.valid ? (
            <span className="badge badge-ok">valid</span>
          ) : (
            <span className="badge badge-ng">{screen.issueCount} issue(s)</span>
          )}
          <button type="button" className="edit-screen-button" onClick={onEdit}>
            編集
          </button>
        </div>
        {screen.description ? (
          <p className="muted screen-description">
            {screen.description}{" "}
            {active === "overview" && (
              <button className="link" id="overview-source" onClick={() => openPanel("raw")}>
                原文を見る
              </button>
            )}
          </p>
        ) : null}
        <dl className="screen-meta">
          <div>
            <dt>id</dt>
            <dd>
              <code>{screen.id}</code>
            </dd>
          </div>
          {screen.route ? (
            <div>
              <dt>route</dt>
              <dd>
                <code>{screen.route}</code>
              </dd>
            </div>
          ) : null}
        </dl>
      </header>

      {active !== "overview" && screen.warnings.length > 0 ? (
        <ul className="warnings">
          {screen.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      ) : null}

      <nav className="tabs" role="tablist" aria-label="画面仕様の詳細">
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            aria-controls={`panel-${t.id}`}
            tabIndex={active === t.id ? 0 : -1}
            className={active === t.id ? "tab active" : "tab"}
            role="tab"
            aria-selected={active === t.id}
            onKeyDown={(event) => onTabKeyDown(event, tabs.indexOf(t))}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div id={`panel-${active}`} role="tabpanel" aria-labelledby={`tab-${active}`} tabIndex={0}>
        {active === "overview" && (
          <ScreenOverview
            screen={screen}
            onField={openField}
            onEvent={openEvent}
            onApi={openApi}
            onTab={openPanel}
          />
        )}
        {active === "fields" ? (
          <FieldReviewWorkspace
            screen={screen}
            onOpenTab={selectTab}
            onOpenEvent={openEvent}
            onOpenApi={openApi}
            onNavigateField={onNavigateField}
          />
        ) : null}
        {active === "params" && screen.params ? <ParamsTab screen={screen} /> : null}
        {active === "access" && screen.accessControl ? (
          <AccessTab screen={screen} accessControl={screen.accessControl} />
        ) : null}
        {active === "states" && screen.stateMachine ? (
          <StatesTab
            onVerify={inspect}
            screen={screen}
            selectedEvent={selectedEvent}
            onBackToFields={() => selectTab("fields")}
            onOpenApi={openApi}
          />
        ) : null}
        {active === "api" ? (
          <ApiTab screen={screen} selectedApi={selectedApi} onOpenEvent={openEvent} />
        ) : null}
        {active === "transitions" ? (
          <TransitionsTab screen={screen} screenIds={screenIds} onNavigate={onNavigate} />
        ) : null}
        {active === "verify" ? (
          <VerificationPanel
            screen={screen}
            selected={selectedEvent}
            onSelect={inspect}
            onOpenEvent={openEvent}
            onField={openField}
          />
        ) : null}
        {active === "tests" ? <TestItemsTab screen={screen} onOpenEvent={openEvent} /> : null}
        {active === "raw" ? (
          <section>
            <pre className="raw">
              <code>
                <CodeHighlight source={screen.rawText} />
              </code>
            </pre>
          </section>
        ) : null}
      </div>
    </>
  );
}

function TestItemsTab({
  screen,
  onOpenEvent,
}: {
  screen: ScreenView;
  onOpenEvent: (eventId: string) => void;
}) {
  const [category, setCategory] = useState("all");
  const categories = Array.from(new Set(screen.testItems.map((item) => item.category)));
  const items =
    category === "all" ? screen.testItems : screen.testItems.filter((item) => item.category === category);
  const download = (format: "markdown" | "csv") => {
    const content =
      format === "csv" ? testItemsToCsv(screen.testItems) : testItemsToMarkdown(screen.testItems);
    const mime = format === "csv" ? "text/csv;charset=utf-8" : "text/markdown;charset=utf-8";
    const extension = format === "csv" ? "csv" : "md";
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${screen.id}-test-items.${extension}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section>
      <BranchCoveragePanel screen={screen} onOpenEvent={onOpenEvent} />
      <p className="muted">形式化された仕様から機械的に導出したテスト候補です。</p>
      <div className="test-export">
        <button className="test-export-button" onClick={() => download("markdown")}>
          Markdownをダウンロード
        </button>
        <button className="test-export-button" onClick={() => download("csv")}>
          CSVをダウンロード
        </button>
      </div>
      <div className="test-filters" role="group" aria-label="テストカテゴリ">
        {["all", ...categories].map((value) => (
          <button
            key={value}
            className={category === value ? "test-filter active" : "test-filter"}
            onClick={() => setCategory(value)}
          >
            {value === "all" ? `すべて (${screen.testItems.length})` : value}
          </button>
        ))}
      </div>
      <div className="table-scroll test-items-scroll">
        <table className="fields test-items">
          <thead>
            <tr>
              <th>ID</th>
              <th>カテゴリ</th>
              <th>対象</th>
              <th>テスト条件</th>
              <th>前提・入力</th>
              <th>期待結果</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <code>{item.id}</code>
                </td>
                <td>
                  <span className="badge badge-region">{item.category}</span>
                </td>
                <td>
                  <code>{item.target}</code>
                </td>
                <td>{item.title}</td>
                <td>
                  {item.params || item.given ? (
                    <dl className="test-context">
                      {item.params ? (
                        <>
                          <dt>params</dt>
                          <dd>
                            <code>{JSON.stringify(item.params)}</code>
                          </dd>
                        </>
                      ) : null}
                      {item.given ? (
                        <>
                          <dt>given</dt>
                          <dd>
                            <code>{JSON.stringify(item.given)}</code>
                          </dd>
                        </>
                      ) : null}
                    </dl>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td>{item.expected}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function stateDisplay(screen: ScreenView, stateId?: string) {
  if (!stateId) return "未定義";
  const state = screen.stateMachine?.states.find((item) => item.key === stateId);
  return state?.name ? state.name + "（" + stateId + "）" : stateId;
}

function EventTriggerDescription({
  screen,
  event,
}: {
  screen: ScreenView;
  event: ScreenView["events"][number];
}) {
  if (event.target) {
    const field = screen.fields.find((item) => item.key === event.target);
    return (
      <>
        {field ? "「" + field.label + "」" : "画面要素"}を操作したとき <code>{event.target}</code>
      </>
    );
  }
  if (event.trigger?.includes(".")) {
    const [instanceId, componentEvent] = event.trigger.split(".", 2);
    return (
      <>
        Component <code>{instanceId}</code> から <code>{componentEvent}</code> が発生したとき
      </>
    );
  }
  return event.trigger ? (
    <>
      <code>{event.trigger}</code> が発生したとき
    </>
  ) : (
    <span className="muted">きっかけは未定義です</span>
  );
}

function eventApiKeys(event: ScreenView["events"][number]): string[] {
  return [
    ...new Set(
      [event.apiCall, ...event.branches.map((branch) => branch.apiCall)].filter(
        (key): key is string => !!key,
      ),
    ),
  ];
}

function StatesTab({
  onVerify,
  screen,
  selectedEvent,
  onBackToFields,
  onOpenApi,
}: {
  screen: ScreenView;
  onVerify: (id: string) => void;
  selectedEvent?: string;
  onBackToFields: () => void;
  onOpenApi: (apiKey: string) => void;
}) {
  return (
    <section>
      <p className="muted">states / events から生成した状態遷移図と、分岐ごとの期待結果です。</p>
      <StateDiagram sm={screen.stateMachine!} />
      {screen.events.length > 0 ? (
        <div className="events">
          <div className="detail-section-head events-head">
            <h2>イベントの動作</h2>
            {selectedEvent ? (
              <button type="button" className="link" onClick={onBackToFields}>
                項目へ戻る
              </button>
            ) : null}
          </div>
          {screen.events.map((event) => (
            <article
              key={event.key}
              className={
                selectedEvent === event.key ? "event-card event-flow selected-event" : "event-card event-flow"
              }
              data-event-id={event.key}
              tabIndex={-1}
            >
              <header>
                <h3>
                  <code>{event.key}</code>
                </h3>
                <div className="event-api-links">
                  {screen.valid && (
                    <button type="button" className="link" onClick={() => onVerify(event.key)}>
                      この操作を検証
                    </button>
                  )}
                  {eventApiKeys(event).map((apiKey) => (
                    <button key={apiKey} type="button" className="link" onClick={() => onOpenApi(apiKey)}>
                      API <code>{apiKey}</code> ↗
                    </button>
                  ))}
                </div>
              </header>
              <EventFlowDiagram event={event} onOpenApi={onOpenApi} />
              <details className="event-details">
                <summary>処理の詳細</summary>
                <div className="event-flow event-detail-content">
                  <div className="event-flow-step">
                    <strong>きっかけ</strong>
                    <p>
                      <EventTriggerDescription screen={screen} event={event} />
                    </p>
                  </div>
                  {event.context.length ? (
                    <div className="event-flow-step">
                      <strong>引き渡す値</strong>
                      <dl className="event-context-list">
                        {event.context.map((item) => (
                          <div key={item.name}>
                            <dt>
                              <code>event.{item.name}</code>
                            </dt>
                            <dd>
                              <code>{item.type}</code>
                              {item.description ? " — " + item.description : null}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : null}
                  <div className="event-flow-step">
                    <strong>{event.branches.length ? "条件分岐" : "実行する処理"}</strong>
                    <p className="event-route">
                      <span>{stateDisplay(screen, event.from)}</span> から{" "}
                      {event.branches.length > 0 ? (
                        <span>{event.branches.length}つの条件に応じて処理</span>
                      ) : (
                        <span>{stateDisplay(screen, event.to)}へ変更</span>
                      )}
                      {event.apiCall ? (
                        <>
                          {" "}
                          · <code>{event.apiCall}</code> APIを実行
                        </>
                      ) : null}
                    </p>
                    {event.branches.length > 0 ? (
                      <div className="event-branches">
                        {event.branches.map((branch) => (
                          <section key={branch.id} className="event-branch">
                            <h4>
                              <code>{branch.id}</code> ·{" "}
                              {branch.otherwise ? "その他の場合" : <code>{branch.when}</code>}
                            </h4>
                            <OutcomeBlock screen={screen} label="この条件で起きること" outcome={branch} />
                            {branch.apiCall ? (
                              <p className="muted">
                                API <code>{branch.apiCall}</code>
                              </p>
                            ) : null}
                            {branch.onSuccess ? (
                              <OutcomeBlock screen={screen} label="成功したとき" outcome={branch.onSuccess} />
                            ) : null}
                            {branch.onError ? (
                              <OutcomeBlock
                                screen={screen}
                                label="エラーになったとき"
                                outcome={branch.onError}
                              />
                            ) : null}
                            {branch.onError?.cases.map((errorCase, index) => (
                              <OutcomeBlock
                                screen={screen}
                                key={`${branch.id}:error:${index}`}
                                label={`エラー条件 ${errorCase.status ?? "*"} / ${errorCase.code ?? "*"}`}
                                outcome={errorCase}
                              />
                            ))}
                          </section>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <OutcomeBlock
                    screen={screen}
                    numbered
                    label="実行後"
                    outcome={{ to: event.to, expects: event.expects }}
                  />
                  {event.onSuccess ? (
                    <OutcomeBlock screen={screen} numbered label="成功したとき" outcome={event.onSuccess} />
                  ) : null}
                  {event.onError ? (
                    <>
                      <OutcomeBlock
                        screen={screen}
                        numbered
                        label="エラーになったとき"
                        outcome={event.onError}
                      />
                      {event.onError.cases.map((errorCase, index) => (
                        <OutcomeBlock
                          screen={screen}
                          numbered
                          key={`${errorCase.status ?? "*"}:${errorCase.code ?? "*"}:${index}`}
                          label={`エラー条件 ${[
                            errorCase.status !== undefined ? `HTTP ${errorCase.status}` : null,
                            errorCase.code ? `code=${errorCase.code}` : null,
                          ]
                            .filter(Boolean)
                            .join(" / ")}`}
                          outcome={errorCase}
                        />
                      ))}
                    </>
                  ) : null}
                </div>
              </details>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function OutcomeBlock({
  label,
  outcome,
  screen,
  numbered = false,
}: {
  label: string;
  outcome: EventOutcomeView;
  screen: ScreenView;
  numbered?: boolean;
}) {
  if (!outcome.to && !outcome.navigate && !outcome.expects) return null;
  return (
    <div className={numbered ? "event-flow-step event-outcome" : "event-outcome"}>
      <h4>{label}</h4>
      <p>
        {outcome.to ? <>状態を「{stateDisplay(screen, outcome.to)}」へ変更</> : null}
        {outcome.navigate ? (
          <>
            {" "}
            · 画面 <code>{outcome.navigate}</code> へ移動
          </>
        ) : null}
      </p>
      {outcome.expects ? <ExpectationDetails expects={outcome.expects} /> : null}
    </div>
  );
}

function ExpectationDetails({ expects }: { expects: ExpectationView }) {
  return (
    <div className="expectation">
      <span className="expectation-label">期待する結果</span>
      <ul className="rules">
        {expects.state ? (
          <li>
            状態: <code>{expects.state}</code>
          </li>
        ) : null}
        {expects.navigate ? (
          <li>
            移動先: <code>{expects.navigate}</code>
          </li>
        ) : null}
        {expects.message ? (
          <li>
            message:{" "}
            <span className={`message-kind message-${expects.message.kind}`}>{expects.message.kind}</span>{" "}
            {expects.message.text ? <span>{expects.message.text}</span> : null}
            {expects.message.key ? <code>{expects.message.key}</code> : null}
          </li>
        ) : null}
        {expects.fields.map((field) => (
          <li key={field.field}>
            field <code>{field.field}</code>:{" "}
            {field.expression !== undefined ? (
              <>
                expression=<code>{field.expression}</code>{" "}
              </>
            ) : null}
            {field.value !== undefined ? (
              <>
                value=<code>{formatExpectedValue(field.value)}</code>{" "}
              </>
            ) : null}
            {field.visible !== undefined ? (
              <>
                visible=<code>{String(field.visible)}</code>{" "}
              </>
            ) : null}
            {field.enabled !== undefined ? (
              <>
                enabled=<code>{String(field.enabled)}</code>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function formatExpectedValue(value: unknown): string {
  if (typeof value === "string") return value;
  const json = JSON.stringify(value);
  return json === undefined ? String(value) : json;
}

function ParamsTab({ screen }: { screen: ScreenView }) {
  return (
    <section>
      {(["path", "query"] as const).map((kind) =>
        screen.params && screen.params[kind].length > 0 ? (
          <div key={kind}>
            <h3>{kind}</h3>
            <table className="fields">
              <thead>
                <tr>
                  <th>名前</th>
                  <th>型</th>
                  <th>必須</th>
                  <th>既定</th>
                  <th>候補</th>
                  <th>説明</th>
                </tr>
              </thead>
              <tbody>
                {screen.params[kind].map((p) => (
                  <tr key={p.name}>
                    <td>
                      <code>{p.name}</code>
                    </td>
                    <td>{p.type ? <code>{p.type}</code> : <span className="muted">—</span>}</td>
                    <td>{p.required ? "必須" : <span className="muted">任意</span>}</td>
                    <td>
                      {p.default !== undefined ? (
                        <code>{String(p.default)}</code>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      {p.enum ? (
                        <code>{p.enum.map(String).join(", ")}</code>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>{p.description ?? <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null,
      )}
    </section>
  );
}

/** "*" 既定を解決した実効値（個別指定 > "*" > 未定義）。 */
function effectiveAccess(
  map: Record<string, { view?: boolean; edit?: boolean; execute?: boolean }>,
  key: string,
  prop: "view" | "edit" | "execute",
): boolean | undefined {
  const specific = map[key]?.[prop];
  if (typeof specific === "boolean") return specific;
  const wild = map["*"]?.[prop];
  return typeof wild === "boolean" ? wild : undefined;
}

function AccessCell({ value }: { value?: boolean }) {
  if (value === true) return <span className="ac-yes">許可</span>;
  if (value === false) return <span className="ac-no">拒否</span>;
  return <span className="muted">未定義</span>;
}

function AccessTab({ screen, accessControl }: { screen: ScreenView; accessControl: AccessControlView }) {
  const roles = accessControl.roles;
  const fieldKeys = screen.fields.map((f) => f.key);
  const eventKeys = screen.events.map((e) => e.key);
  return (
    <section>
      <p className="muted">
        role × リソース × 操作。<code>*</code> 既定を解決した実効値です。
      </p>

      <h3>画面（view）</h3>
      <table className="fields">
        <thead>
          <tr>
            <th>role</th>
            <th>view</th>
          </tr>
        </thead>
        <tbody>
          {roles.map((r) => (
            <tr key={r.role}>
              <td>
                <code>{r.role}</code>
              </td>
              <td>
                <AccessCell value={r.screenView} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>フィールド（view / edit）</h3>
      <table className="fields matrix">
        <thead>
          <tr>
            <th rowSpan={2}>field</th>
            {roles.map((r) => (
              <th key={r.role} colSpan={2}>
                {r.role}
              </th>
            ))}
          </tr>
          <tr>
            {roles.map((r) => (
              <Fragment key={r.role}>
                <th>view</th>
                <th>edit</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {fieldKeys.map((fk) => (
            <tr key={fk}>
              <td>
                <code>{fk}</code>
              </td>
              {roles.map((r) => (
                <Fragment key={r.role}>
                  <td>
                    <AccessCell value={effectiveAccess(r.fields, fk, "view")} />
                  </td>
                  <td>
                    <AccessCell value={effectiveAccess(r.fields, fk, "edit")} />
                  </td>
                </Fragment>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {eventKeys.length > 0 ? (
        <>
          <h3>イベント（execute）</h3>
          <table className="fields matrix">
            <thead>
              <tr>
                <th>event</th>
                {roles.map((r) => (
                  <th key={r.role}>{r.role}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {eventKeys.map((ek) => (
                <tr key={ek}>
                  <td>
                    <code>{ek}</code>
                  </td>
                  {roles.map((r) => (
                    <td key={r.role}>
                      <AccessCell value={effectiveAccess(r.events, ek, "execute")} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </section>
  );
}

function TransitionsTab({
  screen,
  screenIds,
  onNavigate,
}: {
  screen: ScreenView;
  screenIds: string[];
  onNavigate: (id: string) => void;
}) {
  const known = new Set(screenIds);
  return (
    <section>
      <p className="muted">遷移先が読み込み済みならクリックでその仕様書へ移動します。</p>
      <ul className="rules">
        {screen.transitions.map((t) => (
          <li key={t.key}>
            <code>{t.key}</code> →{" "}
            {known.has(t.to) ? (
              <button className="link" onClick={() => onNavigate(t.to)}>
                <code>{t.to}</code> ↗
              </button>
            ) : (
              <code title="未読み込みの画面">{t.to}</code>
            )}
            {t.trigger ? <span className="muted"> （{t.trigger}）</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
