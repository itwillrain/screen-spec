import { ViewerDesign } from "./viewer-design";
import { closeReviewField, navigateScreen } from "./navigation";
import { createCompiledRuntime, type ScreenIr } from "@screen-spec/core/runtime";
import { lazy, Suspense, useState, useLayoutEffect, useRef, useContext } from "react";
import { notificationRequest } from "../../../examples/pages/notifications/request.mjs";

import { CurrentScreen } from "./dsl-directory";
const channels: Record<string, string> = { web: "Web", email: "メール", push: "プッシュ通知" };
const DateInspector = lazy(() => import("./DateInspector"));
type Notice = { id: string; title: string; body: string; status: string; channel: string; publishAt: string };
const key = "screen-spec:notifications:v1";
const initial: Notice[] = [
  {
    id: "N1",
    title: "定期メンテナンス",
    body: "深夜にサービスを停止します。",
    channel: "web",
    status: "published",
    publishAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "N2",
    title: "機能追加のお知らせ",
    body: "新しい検索機能を公開します。",
    channel: "email",
    status: "scheduled",
    publishAt: "2099-01-01T00:00:00Z",
  },
];
const statuses: Record<string, string> = {
  published: "公開中",
  scheduled: "公開予約",
  archived: "アーカイブ",
  draft: "下書き",
};
function readRows(): Notice[] {
  try {
    const rows = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      Array.isArray(rows) &&
      rows.length &&
      rows.every(
        (r) =>
          r &&
          Object.keys(initial[0]).every((k) => typeof r[k] === "string") &&
          r.id &&
          Number.isFinite(Date.parse(r.publishAt)),
      ) &&
      new Set(rows.map((r) => r.id)).size === rows.length
    )
      return rows;
  } catch {
    return initial;
  }
  return initial;
}
function persist(row: Notice) {
  sessionStorage.setItem(key, JSON.stringify([row, ...readRows().filter((r) => r.id !== row.id)]));
}
function go(page: string, id?: string) {
  navigateScreen("?screen=notification-" + page + (id ? "&notificationId=" + encodeURIComponent(id) : ""));
}
function japan(iso: string) {
  return new Date(Date.parse(iso) + 9 * 3600000).toISOString().slice(0, 16);
}
export function NotificationReview({ ir }: { ir: ScreenIr }) {
  const [rows, setRows] = useState(readRows);
  const id = new URLSearchParams(location.search).get("notificationId");
  if (ir.name === "NotificationList") return <List ir={ir} rows={rows} />;
  if (ir.name === "NotificationEdit" && id === null) return <Editor ir={ir} />;
  const row = rows.find((r) => r.id === (id ?? "N1"));
  if (!row)
    return (
      <p role="alert">
        該当するお知らせがありません。<a href="?screen=notification-list">一覧へ戻る</a>
      </p>
    );
  return ir.name === "NotificationEdit" ? (
    <Editor ir={ir} row={row} />
  ) : (
    <Detail
      key={row.status}
      ir={ir}
      row={row}
      onArchived={(updated) => setRows(rows.map((item) => (item.id === updated.id ? updated : item)))}
    />
  );
}
function List({ ir, rows }: { ir: ScreenIr; rows: Notice[] }) {
  const [rt] = useState(() => {
    const session = createCompiledRuntime(ir, {
      notificationRows: rows.slice(0, 20),
      notificationTotal: rows.length,
    });
    session.send("loadedButton");
    return session;
  });
  const [reverse, setReverse] = useState(false);
  const [data, setData] = useState(() => rt.snapshot().data);
  const result = data.notificationRows as Notice[];
  const page = Number(data.page);
  function search(action: string, target = 1) {
    rt.send("pageInput", { value: target });
    const output = rt.send(action);
    if (!output || !output[0]) return;
    const [{ id, args }] = output;
    const matches = rows.filter(
      (r) => (r.title + " " + r.body).includes(String(args[0])) && (!args[1] || args[1] === r.status),
    );
    const descending = action === "sortButton" ? !reverse : reverse;
    if (descending) matches.reverse();
    const start = (Number(args[2]) - 1) * 20;
    const items = matches.slice(start, start + 20);
    rt.reply(id, {
      kind: "success",
      result: { data: items, total: matches.length, page: Number(args[2]), pageSize: 20 },
    });
    rt.send(items.length ? "loadedButton" : "emptyButton");
    setData(rt.snapshot().data);
    setReverse(descending);
  }
  return (
    <section aria-label="お知らせ検索">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          search("searchButton");
        }}
      >
        <label>
          キーワード
          <input
            maxLength={100}
            disabled={!result.length}
            onChange={(e) => rt.send("keyword", { value: e.currentTarget.value })}
          />
        </label>
        <label>
          公開状態
          <select
            disabled={!result.length}
            onChange={(e) => rt.send("status", { value: e.currentTarget.value })}
          >
            <option value="">すべて</option>
            {Object.entries(statuses).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!result.length}>検索する</button>
        <button type="button" disabled={!result.length} onClick={() => search("sortButton")}>
          並べ替え
        </button>
      </form>
      {!result.length ? (
        <p role="status">
          該当なし。<a href="?screen=notification-list">検索条件を解除</a>
        </p>
      ) : (
        <>
          <button
            onClick={() => {
              if (rt.send("createButton")) go("edit");
            }}
          >
            お知らせを作成
          </button>
          <p>
            {String(data.notificationTotal)}件 · {page}ページ
          </p>
          <ul>
            {result.map((r) => (
              <li key={r.id}>
                <button
                  onClick={() => {
                    if (rt.send("row.open", { key: [r.id] }))
                      go("detail", String(rt.snapshot().data.selectedId));
                  }}
                >
                  {r.title}の詳細
                </button>{" "}
                {statuses[r.status]} · {r.channel} · {japan(r.publishAt).replace("T", " ")} JST
              </li>
            ))}
          </ul>
          {page > 1 && <button onClick={() => search("pageButton", page - 1)}>前へ</button>}
          {page * 20 < Number(data.notificationTotal) && (
            <button onClick={() => search("pageButton", page + 1)}>次へ</button>
          )}
        </>
      )}
    </section>
  );
}
function Detail({
  ir,
  row,
  onArchived,
}: {
  ir: ScreenIr;
  row: Notice;
  onArchived: (updated: Notice) => void;
}) {
  const [rt] = useState(() => {
    const session = createCompiledRuntime(ir, { notificationId: row.id });
    const output = session.send("fetchButton");
    if (!output || output[0]?.args[0] !== row.id) return;
    session.reply(output[0].id, { kind: "success", result: { data: row } });
    if (session.send("loadedButton")) return session;
  });
  const [error, setError] = useState("");
  if (!rt) return <p role="alert">取得に失敗しました</p>;
  function archive() {
    const output = rt?.send("archiveButton");
    if (!rt || !output || !output[0]) return;
    const data = { ...row, status: "archived" };
    try {
      persist(data);
    } catch {
      rt.reply(output[0].id, { kind: "failure" });
      setError("アーカイブに失敗しました");
      return;
    }
    rt.reply(output[0].id, { kind: "success", result: { data } });
    onArchived(data);
  }
  return (
    <section aria-label="お知らせ詳細">
      <h2>{String(rt.read("title"))}</h2>
      <p>{String(rt.read("body"))}</p>
      <p>
        {statuses[row.status]} · {row.channel} · {japan(row.publishAt).replace("T", " ")} JST
      </p>
      <button
        onClick={() => {
          if (rt.send("editButton")) go("edit", row.id);
        }}
      >
        編集する
      </button>
      {rt.read("archiveButton") !== undefined && <button onClick={archive}>アーカイブ</button>}
      <button
        onClick={() => {
          if (rt.send("backButton")) go("list");
        }}
      >
        一覧へ戻る
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
function Editor({ ir, row }: { ir: ScreenIr; row?: Notice }) {
  const [rt] = useState(() =>
    createCompiledRuntime(ir, {
      creating: !row,
      notificationId: row?.id ?? "",
      subject: row?.title ?? "",
      content: row?.body ?? "",
      destination: row?.channel ?? "web",
      timing: row?.status === "scheduled" ? "scheduled" : "now",
      date: row?.status === "scheduled" ? row.publishAt : "",
    }),
  );
  const [snapshot, setSnapshot] = useState(() => rt.snapshot());
  const [error, setError] = useState("");
  const d = snapshot.data;
  function change(id: string, value?: string) {
    rt.send(id, value === undefined ? {} : { value });
    setSnapshot(rt.snapshot());
    setError("");
  }
  function save() {
    const output = rt.send(row ? "saveButton" : "createSaveButton");
    if (!output || !output[0]) {
      setError("タイトル・本文・配信先と予約時の公開日時を確認してください");
      return;
    }
    const request = output[0];
    try {
      const now = Date.now();
      const wire = notificationRequest(request, now);
      const { title, body, channel, publishAt } = wire.body;
      const data = {
        id: row?.id ?? crypto.randomUUID(),
        title,
        body,
        channel,
        status: publishAt ? "scheduled" : "published",
        publishAt: publishAt ?? new Date(now).toISOString(),
      };
      persist(data);
      rt.reply(request.id, { kind: "success", result: { data } });
      go("detail", String(rt.snapshot().data.notificationId));
    } catch (e) {
      rt.reply(request.id, { kind: "failure" });
      setSnapshot(rt.snapshot());
      setError(e instanceof Error ? e.message : "保存に失敗しました");
    }
  }
  const { Layout, Fields, Preview } = useContext(ViewerDesign);
  const design = useContext(CurrentScreen);
  const dateId = ir.views.find((view) => view.bind?.[0] === "date")?.id;
  const dateField = design?.fields.find((field) => field.key === dateId);
  const inspecting = !!dateField && new URLSearchParams(location.search).get("inspect") === dateField.key;
  const origin = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (inspecting) closeButton.current?.focus();
    else if (wasOpen.current) origin.current?.focus();
    wasOpen.current = inspecting;
  }, [inspecting]);
  function closeInspector() {
    if (closeReviewField()) return;
    const url = new URL(location.href);
    url.searchParams.delete("inspect");
    navigateScreen(url.href);
    requestAnimationFrame(() => origin.current?.focus());
  }
  if (snapshot.state === "previewing")
    return (
      <section aria-label="プレビュー">
        <h2>{String(rt.read("previewTitle"))}</h2>
        <p>{String(rt.read("previewBody"))}</p>
        <button onClick={() => change("closeButton")}>閉じる</button>
      </section>
    );
  return (
    <Layout
      editor={
        <section className="notice-editor" aria-label="お知らせ入力">
          <h2>{row ? "編集 · " + row.id : "新規作成"}</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <Fields
              title={
                <label>
                  タイトル
                  <input
                    required
                    maxLength={100}
                    value={String(d.subject)}
                    onChange={(e) => change("title", e.currentTarget.value)}
                  />
                </label>
              }
              body={
                <label>
                  本文
                  <textarea
                    required
                    maxLength={5000}
                    value={String(d.content)}
                    onChange={(e) => change("body", e.currentTarget.value)}
                  />
                </label>
              }
              channel={
                <label>
                  配信先
                  <select
                    value={String(d.destination)}
                    onChange={(e) => change("channel", e.currentTarget.value)}
                  >
                    {Object.entries(channels).map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              }
              timing={
                <fieldset>
                  <legend>公開タイミング</legend>
                  {dateField && (
                    <button
                      ref={origin}
                      id="date-origin"
                      type="button"
                      aria-expanded={inspecting}
                      onClick={() => {
                        if (inspecting) {
                          closeInspector();
                          return;
                        }
                        const url = new URL(location.href);
                        url.searchParams.set("inspect", dateField.key);
                        navigateScreen(url.href, true);
                      }}
                    >
                      項目定義
                    </button>
                  )}
                  {["now", "scheduled"].map((t) => (
                    <label key={t}>
                      <input
                        type="radio"
                        name="timing"
                        checked={d.timing === t}
                        onChange={() => change("deliveryTiming", t)}
                      />
                      {t === "now" ? "保存後すぐに公開" : "日時を指定して公開"}
                    </label>
                  ))}
                  {d.timing === "scheduled" && (
                    <label>
                      公開日時（日本時間）
                      <input
                        type="datetime-local"
                        aria-describedby="date-guidance"
                        required
                        value={d.date ? japan(String(d.date)) : ""}
                        onChange={(e) => {
                          const date = e.currentTarget.value;
                          change("publishAt", date ? date + ":00+09:00" : "");
                        }}
                      />
                    </label>
                  )}
                  {d.timing === "scheduled" && (
                    <p id="date-guidance" role="status">
                      {d.date
                        ? "予約時は必須。現在より後の日時を分単位で指定してください。"
                        : "日時指定で公開 · 未入力。公開日時を入力するまで" +
                          (row ? "保存" : "作成") +
                          "できません。"}
                    </p>
                  )}
                </fieldset>
              }
            />
            {error && <p role="alert">{error}</p>}
            <div className="notice-actions">
              <button type="button" onClick={() => change("previewButton")}>
                プレビュー
              </button>
              <button type="submit">{row ? "保存する" : "作成する"}</button>
              <button
                type="button"
                onClick={() => {
                  if (rt.send("cancelButton")) go("list");
                }}
              >
                キャンセル
              </button>
            </div>
          </form>
        </section>
      }
      side={
        inspecting && design && dateField ? (
          <section
            className="notice-side"
            aria-label={dateField.label + "の項目定義"}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeInspector();
            }}
          >
            <button type="button" ref={closeButton} id="date-close" onClick={closeInspector}>
              閉じる
            </button>
            <h2>{dateField.label}</h2>
            <code>
              {dateField.key} · {dateField.type}
            </code>
            <Suspense fallback={<p>項目定義を確認中…</p>}>
              <DateInspector screen={design} field={dateField} />
            </Suspense>
          </section>
        ) : (
          <Preview
            channel={channels[String(d.destination)]}
            timing={
              d.timing === "scheduled"
                ? d.date
                  ? japan(String(d.date)).replace("T", " ") + " JST"
                  : "公開日時未入力"
                : "保存後すぐに公開"
            }
            subject={String(d.subject)}
            content={String(d.content)}
          />
        )
      }
    />
  );
}
