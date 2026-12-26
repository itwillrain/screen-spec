import { DiagnosticList } from "./DiagnosticList";
import { Transitions } from "./BehaviorLinks";
import { relatedApis, transitionEvent } from "./connections";
import { ScreenOverview } from "./ScreenOverview";
import { isRestoring, pushLocation } from "./navigation";
import {
  type ReactNode,
  type ComponentProps,
  Fragment,
  useEffect,
  useState,
  type KeyboardEvent,
} from "react";
import { FieldReviewWorkspace } from "./FieldReviewWorkspace";
import { EventFlowDiagram } from "./EventFlowDiagram";
import { CodeHighlight } from "./CodeHighlight";
import { testItemsToCsv, testItemsToMarkdown } from "@screen-spec/core";
import { StateDiagram } from "./StateDiagram";
import { ApiTab } from "./ApiTab";
import { BranchCoveragePanel } from "./BranchCoveragePanel";
import type { AccessControlView, EventOutcomeView, ExpectationView, ScreenView } from "./screen-view";

type Panel = typeof import("./VerificationPanel").default;
let loadedPanel: Panel | undefined;
function VerificationPanel(props: ComponentProps<Panel>) {
  const [panel, setPanel] = useState<Panel | null | undefined>(() => loadedPanel);
  useEffect(() => {
    if (loadedPanel) return;
    let active = true;
    import("./VerificationPanel").then(
      ({ default: Component }) => {
        loadedPanel = Component;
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
  screens: ScreenView[];
  onNavigate: (screenId: string) => void;
  onNavigateField: (screenId: string, fieldId: string) => void;
  onEdit?: () => void;
}

function currentTab() {
  const query = new URLSearchParams(location.search);
  if (query.has("tab")) return query.get("tab")!;
  if (["field", "component", "instance", "design"].some((k) => query.has(k))) return "fields";
  if (query.has("event")) return "states";
  if (query.has("api")) return "api";
  return "overview";
}

export function ScreenDetail({ screen, screens, onNavigate, onNavigateField, onEdit }: Props) {
  const behavior = [
    { id: "states", label: "操作と状態遷移", show: !!screen.stateMachine || screen.events.length > 0 },
    { id: "access", label: "権限", show: !!screen.accessControl },
  ].filter((item) => item.show);
  const connections = [
    { id: "params", label: "パラメータ", show: !!screen.params },
    {
      id: "transitions",
      label: "画面遷移",
      show:
        screen.transitions.length > 0 ||
        screens.some((source) => source.transitions.some((t) => t.to === screen.id)),
    },
    { id: "api", label: "API 入出力", show: screen.apiBindings.length > 0 || screen.screenData.length > 0 },
  ].filter((item) => item.show);
  const verification = [
    { id: "verify", label: "操作検証", show: true },
    { id: "tests", label: "テスト項目 (" + screen.testItems.length + ")", show: screen.testItems.length > 0 },
    { id: "problems", label: "診断 (" + screen.diagnostics.length + ")", show: true },
  ].filter((item) => item.show);
  const tabs = [
    { id: "overview", label: "概要", show: true },
    { id: "fields", label: "項目", show: true },
    { id: "behavior", label: "振る舞い", show: behavior.length > 0 },
    { id: "connections", label: "連携", show: connections.length > 0 },
    { id: "verification", label: "検証", show: true },
    { id: "raw", label: screen.sourceUri.endsWith(".view.json") ? "生成データ" : "Raw YAML", show: true },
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
    const keepEvent =
      verification.some((t) => t.id === next) && (group === "verification" || active === "states");
    if (!keepEvent) setSelectedEvent(undefined);
    setSelectedApi(undefined);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    if (next === "overview")
      for (const key of ["field", "component", "instance", "instanceField", "design"])
        url.searchParams.delete(key);
    if (!keepEvent) url.searchParams.delete("event");
    url.searchParams.delete("api");
    pushLocation(url);
  };
  const groups = [
    { id: "behavior", label: "振る舞い", items: behavior },
    { id: "connections", label: "連携", items: connections },
    { id: "verification", label: "検証", items: verification },
  ];
  const parentOf = (key: string) =>
    groups.find((g) => g.items.length && (g.id === key || g.items.some((i) => i.id === key)));
  const parent = parentOf(tab);
  const sections = parent?.items ?? [];
  const group = parent?.id ?? (tabs.some((t) => t.id === tab) ? tab : "overview");
  const active = sections.find((t) => t.id === tab)?.id ?? sections[0]?.id ?? group;
  const openPanel = (next: string) => {
    selectTab(next);
    requestAnimationFrame(() => document.getElementById("panel-" + (parentOf(next)?.id ?? next))?.focus());
  };
  const jump = (section: string, id: string) => {
    if (active !== section) selectTab(section);
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  };
  const showEvent = (eventId: string, destination: "states" | "verify" | "tests") => {
    setSelectedEvent(eventId);
    setSelectedApi(undefined);
    setTab(destination);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", destination);
    url.searchParams.set("event", eventId);
    url.searchParams.delete("api");
    pushLocation(url);
  };
  const openEvent = (id: string) => {
    if (active === "states" && selectedEvent === id) {
      const card = document.querySelector<HTMLElement>('[data-event-id="' + CSS.escape(id) + '"]');
      const detail = card?.querySelector<HTMLDetailsElement>(".event-details");
      if (detail) detail.open = true;
      card?.focus();
      return;
    }
    showEvent(id, "states");
  };
  const inspect = (id: string) => showEvent(id, "verify");
  const openField = (id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", "fields");
    url.searchParams.set("field", id);
    for (const key of ["event", "api", "component", "instance", "instanceField"])
      url.searchParams.delete(key);
    pushLocation(url, active === "verify");
    setSelectedEvent(undefined);
    setSelectedApi(undefined);
    setTab("fields");
    requestAnimationFrame(() =>
      document.getElementById("field-detail-title")?.focus({ preventScroll: true }),
    );
  };
  const openApi = (apiKey: string) => {
    if (active === "api" && selectedApi === apiKey) {
      document.querySelector<HTMLElement>('[data-api-binding="' + CSS.escape(apiKey) + '"]')?.focus();
      return;
    }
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
          {onEdit && (
            <button type="button" className="edit-screen-button" onClick={onEdit}>
              編集
            </button>
          )}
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

      {active !== "overview" && group !== "verification" && screen.warnings.length > 0 ? (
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
            tabIndex={group === t.id ? 0 : -1}
            className={group === t.id ? "tab active" : "tab"}
            role="tab"
            aria-selected={group === t.id}
            onKeyDown={(event) => onTabKeyDown(event, tabs.indexOf(t))}
            onClick={() => selectTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div id={`panel-${group}`} role="tabpanel" aria-labelledby={`tab-${group}`} tabIndex={0}>
        {sections.length > 1 && (
          <nav className="review-nav" aria-label={parent?.label + "の内容"}>
            {sections.map((item) => (
              <button
                key={item.id}
                id={"section-" + item.id}
                aria-pressed={item.id === active}
                onClick={() => selectTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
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
        <div className="review-section" hidden={active !== "params" && active !== "access"}>
          {active === "params" && screen.params ? <ParamsTab screen={screen} onApi={openApi} /> : null}
          {active === "access" && screen.accessControl ? (
            <AccessTab onEvent={openEvent} screen={screen} accessControl={screen.accessControl} />
          ) : null}
        </div>
        {active === "states" ? (
          <StatesTab
            onEvent={openEvent}
            onField={openField}
            onTransitions={() => jump("transitions", "routes")}
            onVerify={inspect}
            screen={screen}
            selectedEvent={selectedEvent}
            onBackToFields={() => selectTab("fields")}
            onOpenApi={openApi}
          />
        ) : null}
        {active === "api" ? (
          <ApiTab
            onField={openField}
            onApi={openApi}
            onParam={(id) => jump("params", id)}
            screen={screen}
            selectedApi={selectedApi}
            onOpenEvent={openEvent}
          />
        ) : null}
        {active === "transitions" ? (
          <div tabIndex={-1} id="routes">
            <Transitions screen={screen} screens={screens} onNavigate={onNavigate} onEvent={openEvent} />
          </div>
        ) : null}
        {group === "verification" && active !== "problems" && screen.diagnostics.length > 0 && (
          <p className="warnings">
            エラー {screen.issueCount}件・警告 {screen.warnings.length}件{" "}
            <button className="link" onClick={() => openPanel("problems")}>
              診断を確認
            </button>
          </p>
        )}
        {active === "problems" && (
          <section aria-label="この画面の診断">
            <h2>この画面の診断</h2>
            {!screen.diagnostics.length && (
              <p>現在の画面に診断はありません。操作の検証結果は「操作検証」で確認してください。</p>
            )}
            <DiagnosticList
              screen={screen}
              onField={openField}
              onApi={openApi}
              onEvent={openEvent}
              onSource={() => openPanel("raw")}
            />
          </section>
        )}
        {active === "verify" &&
          (!screen.valid || !screen.events.length ? (
            <p role="status">
              {!screen.valid
                ? "画面仕様にエラーがあるため操作を検証できません。診断から定義を確認してください。"
                : "操作が定義されていないため検証できません。"}
            </p>
          ) : (
            <VerificationPanel
              screen={screen}
              selected={selectedEvent}
              onSelect={inspect}
              onOpenEvent={openEvent}
              onField={openField}
              onTests={(id) => {
                showEvent(id, "tests");
                requestAnimationFrame(() => document.getElementById("test-scope")?.focus());
              }}
            />
          ))}
        {active === "tests" && (
          <TestItemsTab
            key={selectedEvent}
            event={selectedEvent}
            screen={screen}
            onOpenEvent={openEvent}
            onVerify={inspect}
          />
        )}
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
  event,
  onVerify,
  onOpenEvent,
}: {
  screen: ScreenView;
  event?: string;
  onVerify: (id: string) => void;
  onOpenEvent: (eventId: string) => void;
}) {
  const [related, setRelated] = useState(
    !!event && screen.testItems.some((t) => t.target === event && t.category === "transition"),
  );
  const [category, setCategory] = useState("all");
  const candidates = related
    ? screen.testItems.filter((t) => t.target === event && t.category === "transition")
    : screen.testItems;
  const categories = Array.from(new Set(candidates.map((item) => item.category)));
  const items = category === "all" ? candidates : candidates.filter((item) => item.category === category);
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
      <h2 id="test-scope" tabIndex={-1}>
        {related ? event + " の関連テスト" : "テスト項目"}
      </h2>
      {related && (
        <button
          className="link"
          onClick={() => {
            setRelated(false);
            setCategory("all");
          }}
        >
          全操作のテスト項目を見る
        </button>
      )}
      {!related && <BranchCoveragePanel screen={screen} onOpenEvent={onOpenEvent} />}
      <p className="muted">形式化された仕様から機械的に導出したテスト候補です。</p>
      <div className="test-export">
        全項目を出力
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
            {value === "all" ? `すべて (${candidates.length})` : value}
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
                  {item.category === "transition" && screen.events.some((e) => e.key === item.target) ? (
                    <>
                      <button className="link" onClick={() => onOpenEvent(item.target)}>
                        {item.target}
                      </button>{" "}
                      {screen.valid && (
                        <button className="link" onClick={() => onVerify(item.target)}>
                          検証へ
                        </button>
                      )}
                    </>
                  ) : (
                    <code>{item.target}</code>
                  )}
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
  if (!state) return stateId + "（状態の定義がありません）";
  return state.name ? state.name + "（" + stateId + "）" : stateId;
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

function FlowToggle({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="flow-toggle" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && children}
    </details>
  );
}

function StatesTab({
  onEvent,
  onField,
  onTransitions,
  onVerify,
  screen,
  selectedEvent,
  onBackToFields,
  onOpenApi,
}: {
  screen: ScreenView;
  onEvent: (id: string) => void;
  onField: (id: string) => void;
  onTransitions: () => void;
  onVerify: (id: string) => void;
  selectedEvent?: string;
  onBackToFields: () => void;
  onOpenApi: (apiKey: string) => void;
}) {
  return (
    <section>
      {screen.events.length > 0 && (
        <nav className="operation-index" aria-label="操作一覧">
          {screen.events.map((e) => (
            <button
              key={e.key}
              id={"operation-" + e.key}
              aria-current={selectedEvent === e.key}
              onClick={() => onEvent(e.key)}
            >
              {e.key}
              {e.from && (
                <small>
                  {screen.stateMachine?.states.find((state) => state.key === e.from)?.name ?? e.from} から
                </small>
              )}
            </button>
          ))}
        </nav>
      )}
      {selectedEvent && !screen.events.some((e) => e.key === selectedEvent) && (
        <p className="missing-ref">{selectedEvent} — 操作の定義がありません</p>
      )}
      {screen.stateMachine && (
        <FlowToggle title="状態遷移図">
          <StateDiagram sm={screen.stateMachine} />
        </FlowToggle>
      )}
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
                  {event.target && screen.fields.some((f) => f.key === event.target) && (
                    <button className="link" onClick={() => onField(event.target!)}>
                      項目 {event.target}
                    </button>
                  )}
                  {screen.transitions.some((t) => transitionEvent(screen, t.trigger) === event.key) && (
                    <button className="link" onClick={onTransitions}>
                      画面遷移
                    </button>
                  )}
                  {eventApiKeys(event).map((apiKey) =>
                    screen.apiBindings.some((b) => b.key === apiKey) ? (
                      <button key={apiKey} type="button" className="link" onClick={() => onOpenApi(apiKey)}>
                        API <code>{apiKey}</code> ↗
                      </button>
                    ) : (
                      <span className="missing-ref" key={apiKey}>
                        {apiKey} — API定義がありません
                      </span>
                    ),
                  )}
                </div>
              </header>
              {screen.accessControl?.roles.length ? (
                <div className="operation-facts">
                  <strong>実行権限</strong>
                  {screen.accessControl.roles.map((r) => (
                    <span key={r.role}>
                      {r.role} <AccessCell value={effectiveAccess(r.events, event.key, "execute")} />
                    </span>
                  ))}
                </div>
              ) : null}
              {screen.fields
                .filter((f) => f.key === event.target && (f.visibleWhen || f.enabledWhen))
                .map((f) => (
                  <div key={f.key} className="operation-facts">
                    {f.visibleWhen && (
                      <span>
                        表示条件 <code>{f.visibleWhen}</code>
                      </span>
                    )}
                    {f.enabledWhen && (
                      <span>
                        活性条件 <code>{f.enabledWhen}</code>
                      </span>
                    )}
                  </div>
                ))}
              {event.target && !screen.fields.some((f) => f.key === event.target) && (
                <p className="missing-ref">{event.target} — 起点の項目を特定できません</p>
              )}
              {eventApiKeys(event).every((key) => screen.apiBindings.some((b) => b.key === key)) && (
                <FlowToggle title="処理の流れを図で見る">
                  <EventFlowDiagram event={event} onOpenApi={onOpenApi} />
                </FlowToggle>
              )}
              <details className="event-details" open={selectedEvent === event.key}>
                <summary>処理の詳細</summary>
                <div className="event-flow event-detail-content">
                  {(event.trigger || event.target) && (
                    <div className="event-flow-step">
                      <strong>きっかけ</strong>
                      <p>
                        <EventTriggerDescription screen={screen} event={event} />
                      </p>
                    </div>
                  )}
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
                  {(event.from || event.to || event.apiCall || event.branches.length > 0) && (
                    <div className="event-flow-step">
                      <strong>{event.branches.length ? "条件分岐" : "実行する処理"}</strong>
                      <p className="event-route">
                        {event.from && <span>起点 {stateDisplay(screen, event.from)} </span>}
                        {event.branches.length > 0 ? (
                          <span>{event.branches.length}つの条件に応じて処理</span>
                        ) : (
                          event.to && <span>→ {stateDisplay(screen, event.to)}</span>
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
                                <OutcomeBlock
                                  screen={screen}
                                  label="成功したとき"
                                  outcome={branch.onSuccess}
                                />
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
                  )}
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
                  <Recovery screen={screen} event={event} onEvent={onEvent} />
                </div>
              </details>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Recovery({
  screen,
  event,
  onEvent,
}: {
  screen: ScreenView;
  event: ScreenView["events"][number];
  onEvent: (id: string) => void;
}) {
  const failed = new Set(
    [event, ...event.branches].flatMap((e) => [e.onError?.to, ...(e.onError?.cases.map((c) => c.to) ?? [])]),
  );
  const next = screen.events.filter((e) => e.from && failed.has(e.from));
  if (!next.length) return null;
  return (
    <div className="operation-facts">
      <strong>失敗後の状態を起点にする操作</strong>
      {next.map((e) => (
        <button className="link" key={e.key} onClick={() => onEvent(e.key)}>
          {screen.stateMachine?.states.find((s) => s.key === e.from)?.name ?? e.from}から {e.key}
        </button>
      ))}
    </div>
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

function ParamsTab({ screen, onApi }: { screen: ScreenView; onApi: (key: string) => void }) {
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
                  <th>関連API</th>
                </tr>
              </thead>
              <tbody>
                {screen.params[kind].map((p) => (
                  <tr key={p.name} tabIndex={-1} id={kind + "-" + p.name}>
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
                    <td>
                      {relatedApis(screen, kind, p.name).map((m) => (
                        <button className="link" key={m.direction + m.name} onClick={() => onApi(m.name)}>
                          {m.name}
                        </button>
                      ))}
                    </td>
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
  return <span className="muted">拒否（未指定）</span>;
}

function AccessTab({
  screen,
  accessControl,
  onEvent,
}: {
  onEvent: (id: string) => void;
  screen: ScreenView;
  accessControl: AccessControlView;
}) {
  const roles = accessControl.roles;
  const fieldKeys = screen.fields.map((f) => f.key);
  const eventKeys = screen.events.map((e) => e.key);
  return (
    <section>
      <p className="muted">
        個別指定を優先し、指定がなければ <code>*</code> の設定を使います。どちらにもない権限は拒否です。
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
                    <button className="link" onClick={() => onEvent(ek)}>
                      {ek}
                    </button>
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
