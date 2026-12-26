import { ViewerDesign } from "./viewer-design";
import {
  CurrentScreen,
  ReviewContext,
  type DslScreen,
  projectDiagnostics,
  directory,
  folder,
  legacyLocation,
  loadDsl,
  type DslProject,
} from "./dsl-directory";
import { useScreen } from "../experiments/dsl-review/project";
import { DiagnosticList } from "./DiagnosticList";
import { installNavigation, pushLocation } from "./navigation";
import {
  lazy,
  Suspense,
  useContext,
  type ReactNode,
  Activity,
  useMemo,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ProjectTestData } from "@screen-spec/core";
import { loadViewerProject, fetchLoader } from "./screen-view";

import "./review-layout.css";
import { ScreenGraph } from "./ScreenGraph";

const ScreenDetail = lazy(async () => ({ default: (await import("./ScreenDetail")).ScreenDetail }));
type Panel = typeof import("./DslPanel").default;
type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | ({ status: "ready"; project?: DslProject } & Awaited<ReturnType<typeof loadViewerProject>>);

// 'overview' か画面 id
type Selection = "overview" | string;

const targets = ["userId", "notificationId", "roleId"];
const themes = ["system", "light", "dark", "dracula", "monokai"] as const;
type Theme = (typeof themes)[number];

function ThemeControl() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("screen-spec-theme");
    return themes.find((value) => value === saved) ?? "system";
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("screen-spec-theme", theme);
  }, [theme]);
  return (
    <label className="theme-control">
      <span>テーマ</span>
      <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
        <option value="system">システム</option>
        <option value="light">Catppuccin Latte</option>
        <option value="dark">Catppuccin Mocha</option>
        <option value="dracula">Dracula</option>
        <option value="monokai">Monokai</option>
      </select>
    </label>
  );
}

export function App() {
  const { Directory } = useContext(ViewerDesign);
  const [state, setState] = useState<State>({ status: "loading" });
  const [selected, setSelected] = useState<Selection>(
    () => new URLSearchParams(window.location.search).get("screen") ?? "overview",
  );
  const [query, setQuery] = useState(location.search);
  const [legacy, setLegacy] = useState(legacyLocation);
  const [navFilter, setNavFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [problems, setProblems] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("screen-spec-sidebar-collapsed") === "true",
  );
  const [editing, setEditing] = useState(
    () => new URLSearchParams(window.location.search).get("mode") === "edit",
  );
  const [tableQuery, setTableQuery] = useState("");
  const [tableGroup, setTableGroup] = useState("");
  const [graphOpen, setGraphOpen] = useState(false);
  const lastInput = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    localStorage.setItem("screen-spec-sidebar-collapsed", String(next));
  };

  const selectScreen = (selection: Selection, field?: string, section?: string, reference?: string) => {
    if (selection === selected && !field && !editing && !section && !legacy) {
      setNavOpen(false);
      mainRef.current?.focus();
      return;
    }
    setSelected(selection);
    setLegacy(Boolean(field || section));
    setEditing(false);
    const url = new URL(window.location.href);
    url.hash = "";
    for (const key of [
      "inspect",
      "mode",
      "tab",
      "field",
      "component",
      "design",
      "event",
      "api",
      "instance",
      "instanceField",
      ...(selection === selected ? [] : [...targets, "roleOrder"]),
    ])
      url.searchParams.delete(key);
    if (selection === "overview") url.searchParams.delete("screen");
    else url.searchParams.set("screen", selection);
    if (section) url.searchParams.set("tab", section);
    if (reference && (section === "states" || section === "api"))
      url.searchParams.set(section === "states" ? "event" : "api", reference);
    if (field) {
      url.searchParams.set("tab", "fields");
      url.searchParams.set("field", field);
    }
    pushLocation(url);
    setQuery(url.search);
    setNavOpen(false);
    requestAnimationFrame(() => {
      if (field && document.getElementById("field-detail-title")) {
        document.getElementById("field-detail-title")?.focus();
        return;
      }
      if (selection === selected && !section && lastInput.current?.isConnected) {
        lastInput.current.focus();
        if (document.activeElement === lastInput.current) return;
      }
      window.scrollTo(0, 0);
      mainRef.current?.focus({ preventScroll: true });
    });
  };

  useLayoutEffect(
    () =>
      installNavigation(() => {
        const params = new URLSearchParams(location.search);
        setQuery(location.search);
        setLegacy(legacyLocation());
        setEditing(params.get("mode") === "edit");
        setSelected(params.get("screen") ?? "overview");
        setNavOpen(false);
      }),
    [],
  );

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    const specsBase = new URL(`${base}specs/`, window.location.origin).href;
    let cancelled = false;
    Promise.all([loadViewerProject(specsBase, fetchLoader), loadDsl().catch(() => undefined)])
      .then(([data, project]) => {
        if (!cancelled) setState({ status: "ready", ...data, project });
      })

      .catch((e: unknown) => {
        if (!cancelled) setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const entries = useMemo(
    () => (state.status === "ready" ? directory(state.screens, state.project) : []),
    [state],
  );
  if (state.status === "loading") {
    return (
      <main className="page">
        <p className="muted">spec を読み込み中…</p>
      </main>
    );
  }
  if (state.status === "error") {
    return (
      <main className="page">
        <h1>読み込みエラー</h1>
        <p className="badge badge-ng">{state.message}</p>
      </main>
    );
  }

  const screens = state.screens;
  const current = selected === "overview" ? undefined : screens.find((s) => s.id === selected);
  const selectedEntry = entries.find((s) => s.id === selected);

  const showDsl = selectedEntry?.dsl && (!current || editing || !legacy);
  const nq = navFilter.trim().toLowerCase();
  const matched = nq
    ? entries.filter(
        (s) =>
          s.id.toLowerCase().includes(nq) ||
          s.name.toLowerCase().includes(nq) ||
          s.group?.toLowerCase().includes(nq),
      )
    : entries;
  const mixedSources = entries.some((s) => !s.dsl) && entries.some((s) => s.dsl);
  const overview = !showDsl && !current;
  const tableRows = overview
    ? entries.filter(
        (s) =>
          (!tableGroup || (s.group ?? "その他") === tableGroup) &&
          [s.name, s.id, s.route].some((value) =>
            value?.toLowerCase().includes(tableQuery.trim().toLowerCase()),
          ),
      )
    : [];
  const crossWarnings = overview
    ? [
        ...projectDiagnostics(screens, state.projectTestData, state.project),
        ...state.componentGraph.diagnostics,
      ]
    : [];
  const diagnostics = entries.reduce((sum, s) => sum + s.diagnostics.length, 0);
  const navScreens = problems ? matched.filter((s) => s.diagnostics.length) : matched;
  const clearSearch = () => {
    setNavFilter("");
    setProblems(false);
    search.current?.focus();
  };
  const navGroups = [
    ...navScreens.reduce((groups, screen) => {
      const group = screen.group?.trim() || "その他";
      const items = groups.get(group);
      if (items) items.push(screen);
      else groups.set(group, [screen]);
      return groups;
    }, new Map<string, typeof entries>()),
  ];

  return (
    <>
      <a className="skip-link" href="#main-content">
        本文へ移動
      </a>
      <div className={sidebarCollapsed ? "layout sidebar-collapsed" : "layout"}>
        <nav className="sidebar" aria-label="画面ナビゲーション">
          <div className="sidebar-head">
            <p className="eyebrow">screen-spec viewer</p>
            <button
              className="sidebar-collapse"
              type="button"
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? "サイドバーを開く" : "サイドバーを閉じる"}
              onClick={toggleSidebar}
            >
              <span aria-hidden="true">{sidebarCollapsed ? "›" : "‹"}</span>
            </button>
            <button
              className="nav-toggle"
              type="button"
              aria-expanded={navOpen}
              aria-controls="screen-navigation"
              onClick={() => setNavOpen((open) => !open)}
            >
              {navOpen ? "閉じる" : "画面を選ぶ"}
            </button>
          </div>
          <details className="viewer-settings">
            <summary>表示設定</summary>
            <ThemeControl />
          </details>
          {sidebarCollapsed ? (
            <span
              className="sidebar-current"
              title={selectedEntry?.name ?? "画面一覧"}
              aria-label={`現在の画面: ${selectedEntry?.name ?? "画面一覧"}`}
            >
              {selectedEntry?.name?.slice(0, 1) ?? "⌂"}
            </span>
          ) : null}
          <div
            id="screen-navigation"
            onKeyDown={(event) => {
              if (
                event.nativeEvent.isComposing ||
                event.keyCode === 229 ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey
              )
                return;
              if (event.key === "Escape") {
                event.preventDefault();
                if (navFilter || problems) clearSearch();
                else if (navOpen) {
                  setNavOpen(false);
                  document.querySelector<HTMLButtonElement>(".nav-toggle")?.focus();
                }
                return;
              }
              if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-nav-id]"),
              );
              const index = items.findIndex((item) => item === event.target);
              if (event.target !== search.current && index < 0) return;
              if (event.key === "Enter") {
                if (event.target === search.current && nq && items.length) {
                  event.preventDefault();
                  items[0].click();
                }
                return;
              }
              event.preventDefault();
              if (event.key === "ArrowDown") items[index + 1]?.focus();
              else if (index === 0) search.current?.focus();
              else items[index < 0 ? items.length - 1 : index - 1]?.focus();
            }}
            className={navOpen ? "sidebar-content open" : "sidebar-content"}
          >
            <input
              className="filter"
              type="search"
              id="screen-search"
              ref={search}
              aria-describedby="explorer-help"
              placeholder="画面名・ID・グループ"
              aria-label="画面を検索"
              value={navFilter}
              onChange={(e) => setNavFilter(e.target.value)}
            />
            <div className="explorer-tools">
              <button type="button" aria-pressed={problems} onClick={() => setProblems(!problems)}>
                問題のある画面
              </button>
              {navFilter || problems ? (
                <button type="button" aria-label="画面検索を解除" onClick={clearSearch}>
                  解除
                </button>
              ) : null}
            </div>
            <p id="explorer-help" className="explorer-hint" role="status">
              {navScreens.length}件　↑↓ 選択・Enter 開く
            </p>
            <ul className="nav">
              <li>
                <button
                  className={selected === "overview" ? "nav-item active" : "nav-item"}
                  aria-current={selected === "overview" ? "page" : undefined}
                  onClick={() => selectScreen("overview")}
                >
                  画面一覧
                </button>
              </li>
              {navGroups.map(([group, groupScreens]) => (
                <li className="nav-group" key={group}>
                  <p className="nav-group-label">
                    {group}
                    <span>{groupScreens.length}</span>
                  </p>
                  <ul>
                    {groupScreens.map((s) => (
                      <li key={s.id}>
                        <button
                          data-nav-id={s.id}
                          className={selected === s.id ? "nav-item active" : "nav-item"}
                          aria-current={selected === s.id ? "page" : undefined}
                          onClick={() => selectScreen(s.id)}
                        >
                          {s.name || s.id}
                          {mixedSources && s.dsl && (
                            <span className="badge" aria-hidden="true">
                              {" "}
                              DSL
                            </span>
                          )}
                          {problems ? (
                            <span className="explorer-diagnostics">
                              エラー {s.issueCount}・警告 {s.warnings.length}
                            </span>
                          ) : !s.valid ? (
                            <span className="badge badge-ng nav-badge">エラー {s.issueCount}</span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            {navScreens.length === 0 ? (
              <p className="empty" role="status">
                該当する画面はありません。
              </p>
            ) : null}
          </div>
        </nav>

        <main
          onFocusCapture={(event) => {
            if (event.target.closest(".dsl-review form")) lastInput.current = event.target;
          }}
          id="main-content"
          className="page"
          ref={mainRef}
          tabIndex={-1}
        >
          {state.unreadable.length > 0 && (
            <p role="alert">一部のFixtureを検査できません。{state.unreadable.join("、")}</p>
          )}
          {!state.project && <p role="alert">DSLの索引を読み込めません。従来の画面を表示します。</p>}
          {selectedEntry?.dsl && current && !editing && (
            <div className="review-switch">
              <span>
                {selectedEntry.group} / {selectedEntry.name}
              </span>
              <div role="group" aria-label="表示モード">
                {showDsl ? (
                  <strong aria-current="true">操作を試す</strong>
                ) : (
                  <button onClick={() => selectScreen(selected)}>DSLで操作を確認</button>
                )}
                {showDsl ? (
                  <button onClick={() => selectScreen(selected, undefined, "overview")}>
                    設計詳細を開く
                  </button>
                ) : (
                  <strong aria-current="true">設計を見る</strong>
                )}
              </div>
            </div>
          )}
          {selected !== "overview" && !selectedEntry ? (
            <p role="status">指定した画面が見つかりません。画面一覧から選択してください。</p>
          ) : null}
          <CurrentScreen value={current}>
            <DslSelection
              documents={state.projectTestData}
              project={state.project}
              id={selectedEntry?.dsl ? selected : undefined}
              visible={Boolean(showDsl)}
              query={query}
            >
              {!showDsl && current && (
                <Suspense fallback={<p role="status">設計詳細を読み込み中…</p>}>
                  <ScreenDetail
                    key={current.id}
                    screen={current}
                    screens={screens}
                    onNavigate={(id) => selectScreen(id, undefined, "transitions")}
                    onNavigateField={selectScreen}
                  />
                </Suspense>
              )}
            </DslSelection>
          </CurrentScreen>
          {overview && (
            <div className="directory">
              <p className="eyebrow">Screen Spec / Viewer</p>
              <header>
                <h1>画面一覧</h1>
                <p>{entries.length}画面</p>
                <p>定義の診断 {diagnostics}件</p>
                <p>遷移情報未取得 {entries.filter((item) => !item.transitions).length}件</p>
              </header>
              {diagnostics + crossWarnings.length > 0 && (
                <section aria-label="問題一覧">
                  <h2>問題一覧</h2>
                  {screens
                    .filter((s) => s.diagnostics.length)
                    .map((s) => (
                      <section key={s.id}>
                        <h3>
                          {s.name} <code>{s.id}</code>
                        </h3>
                        <DiagnosticList
                          screen={s}
                          onField={(key) => selectScreen(s.id, key)}
                          onApi={(key) => selectScreen(s.id, undefined, "api", key)}
                          onEvent={(key) => selectScreen(s.id, undefined, "states", key)}
                          onSource={() => selectScreen(s.id, undefined, "raw")}
                        />
                      </section>
                    ))}
                  {crossWarnings.length > 0 && (
                    <section>
                      <h2>横断警告</h2>
                      <ul className="warnings">
                        {crossWarnings.map((d, i) => (
                          <li key={i}>
                            ⚠ {d.message}{" "}
                            {screens.some((s) => s.id === d.where) ? (
                              <button
                                className="link"
                                onClick={() => selectScreen(d.where!, undefined, "raw")}
                              >
                                {d.where} の原文へ
                              </button>
                            ) : (
                              <code>{d.where}</code>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </section>
              )}
              <Directory
                rows={tableRows.map(({ id, name, group, route, diagnostics }) => ({
                  id,
                  name,
                  group,
                  route,
                  count: diagnostics.length,
                }))}
                groups={[...new Set(entries.map((s) => s.group ?? "その他"))]}
                group={tableGroup}
                query={tableQuery}
                onGroup={setTableGroup}
                onSearch={setTableQuery}
                onOpen={selectScreen}
                onProblems={(id) => selectScreen(id, undefined, "problems")}
              />
              <button
                className="graph-toggle"
                aria-expanded={graphOpen}
                aria-controls="directory-graph"
                onClick={() => setGraphOpen(!graphOpen)}
              >
                画面間遷移・図（{entries.reduce((sum, s) => sum + (s.transitions?.length ?? 0), 0)}件）
                <span aria-hidden="true">{graphOpen ? "−" : "＋"}</span>
              </button>
              <div id="directory-graph">
                {graphOpen && <ScreenGraph screens={entries} onNavigate={selectScreen} />}
              </div>
            </div>
          )}
        </main>
      </div>
    </>
  );
}

const emptyProject: DslProject = { items: [], screens: {} };

// One definition cache, but only the current target can retain a mounted review.
function DslSelection({
  project,
  id,
  visible,
  query,
  documents,
  children,
}: {
  project?: DslProject;
  id?: string;
  visible: boolean;
  query: string;
  documents: ProjectTestData[];
  children: ReactNode;
}) {
  const params = new URLSearchParams(query);
  const target = JSON.stringify([id, ...targets.map((key) => params.get(key))]);
  const { screen, failed, retry, replace } = useScreen(project ?? emptyProject, folder, id);
  return (
    <ReviewSession
      key={target}
      inspecting={params.has("inspect")}
      screen={screen}
      visible={visible}
      failed={failed}
      retry={retry}
      replace={replace}
      documents={documents}
    >
      {children}
    </ReviewSession>
  );
}

function ReviewSession({
  inspecting,
  screen,
  visible,
  failed,
  retry,
  replace,
  documents,
  children,
}: {
  inspecting: boolean;
  screen?: DslScreen;
  visible: boolean;
  failed: boolean;
  retry: () => void;
  replace: (value: DslScreen) => void;
  documents: ProjectTestData[];
  children: ReactNode;
}) {
  const [notice, setNotice] = useState("");
  const reviewing = visible && !inspecting;
  const previous = useRef(reviewing);
  const pending = useRef<AbortController | undefined>(undefined);
  // A quick return must not cancel verification. Only supersession or leaving this target does.
  useEffect(() => () => pending.current?.abort(), []);
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  useEffect(() => {
    const check = previous.current && !reviewing;
    previous.current = reviewing;
    if (!check || !screen) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setNotice("仕様の版を確認中です。");
    async function verify(original: DslScreen) {
      const response = await fetch(folder + encodeURIComponent(original.id) + ".json", {
        cache: "no-cache",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      const fresh: DslScreen = await response.json();
      if (fresh.id !== original.id || fresh.kind !== original.kind || !fresh.revision || !fresh.ir)
        throw new Error();
      if (controller.signal.aborted) return;
      if (fresh.revision === original.revision) setNotice("");
      else {
        replace(fresh);
        setNotice("仕様が変更されたため、以前の操作結果を破棄しました。新しい仕様で再確認してください。");
      }
    }
    void verify(screen).catch(() => {
      if (!controller.signal.aborted)
        setNotice("現在の仕様の版を確認できません。読み込み済みの版を表示しています。");
    });
  }, [reviewing, screen, replace]);
  const [Panel, setPanel] = useState<Panel | null>();
  const needed = visible && Panel === undefined;
  useEffect(() => {
    if (!needed) return;
    let active = true;
    import("./DslPanel").then(
      (module) => {
        if (active) setPanel(() => module.default);
      },
      () => {
        if (active) setPanel(null);
      },
    );
    return () => {
      active = false;
    };
  }, [needed]);
  const detail = <ReviewContext value={screen}>{children}</ReviewContext>;
  if (!opened || (!visible && (!screen || !Panel))) return detail;
  if (failed || Panel === null)
    return (
      <p role="alert">
        DSLを読み込めません。
        <button
          onClick={() => {
            retry();
            if (!Panel) setPanel(undefined);
          }}
        >
          再試行
        </button>
      </p>
    );
  if (!screen || !Panel) return <p role="status">DSLを読み込み中…</p>;
  return (
    <>
      {notice && <p role="status">{notice}</p>}
      <ReviewContext value={screen}>
        <Activity mode={visible ? "visible" : "hidden"}>
          <Panel key={screen.revision} screen={screen} documents={documents} />
        </Activity>
      </ReviewContext>
      {detail}
    </>
  );
}
