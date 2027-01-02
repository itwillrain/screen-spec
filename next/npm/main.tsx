import { Workspace, History, useWrites } from "./Workspace";
import { files, localLabel, localToken, team, account, request } from "./session.mjs";
import { inspect } from "./contract.mjs";
import Contract from "./Contract";
import "./team.css";
import "./picture.css";
import { handoff } from "./handoff.mjs";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  CheckCircle2,
  CircleDashed,
  RotateCcw,
  Search,
  Plus,
  ChevronLeft,
  ChevronDown,
  Check,
  Clock3,
  FileText,
  ListFilter,
  Download,
  LockKeyhole,
  CloudOff,
  SquarePen,
  X,
  ShieldCheck,
  ExternalLink,
} from "lucide-react";

import "./app.css";
import Picture from "./Picture";

import { pending, images, freeze } from "./pictures.mjs";

import "./polish.css";
const statuses = ["下書き", "レビュー中", "差戻し", "承認済み"],
  icons = [CircleDashed, Clock3, RotateCcw, CheckCircle2];
const symbols = [Search, ListFilter, FileText, Plus, SquarePen, CheckCircle2];
const tabs = ["概要", "項目", "イベント", "レビュー"];
const projectName = decodeURIComponent(document.querySelector("meta[name=project]").content);
const refKey =
  (files ? "screen-spec-files:" : localToken ? "screen-spec-sqlite:" : "screen-spec-v1:") +
  document.querySelector("meta[name=workspace]").content;
const pad = (n) => String(n).padStart(3, "0");
function load() {
  try {
    const changes = JSON.parse(localStorage.getItem(refKey) || "{}");
    return Object.values(changes);
  } catch {
    return null;
  }
}
function Status({ st }) {
  const Icon = icons[st];
  return (
    <span className={"status st" + st}>
      <Icon />
      {statuses[st]}
    </span>
  );
}
function Select({ label, value, onChange, options }) {
  return (
    <div className="select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o, i) => (
          <option key={i} value={o}>
            {o}
          </option>
        ))}
      </select>
      <ChevronDown />
    </div>
  );
}
function SearchBox({ q, set, input, hint, enter }) {
  return (
    <div className="search">
      <Search />
      <input
        ref={input}
        aria-label={hint}
        placeholder={hint}
        value={q}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && enter) {
            e.preventDefault();
            enter();
          }
          if (e.key === "Escape") {
            set("");
            e.currentTarget.blur();
          }
        }}
      />
      {q ? (
        <button aria-label="検索を解除" onClick={() => set("")}>
          <X />
        </button>
      ) : (
        <kbd>{/Mac|iPhone/.test(navigator.platform) ? "⌘" : "Ctrl"} K</kbd>
      )}
    </div>
  );
}
function Input({ name, value, onChange, disabled = false, large = false }) {
  const Tag = large ? "textarea" : "input";
  return (
    <label>
      {name}
      <Tag data-shared-text="" value={value} readOnly={disabled} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
function Fields({ d, edit, patch, input, selected, showDesign }) {
  const [q, Q] = useState(""),
    [error, E] = useState("");
  const rows = d.fields.filter((row) => row.join(" ").toLowerCase().includes(q.trim().toLowerCase()));
  useEffect(() => {
    if (selected) {
      const el = document.getElementById(selected + "-1") || document.getElementById("loc-" + selected);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [selected]);
  function change(id, j, v) {
    patch({ fields: d.fields.map((r) => (r[0] === id ? r.map((x, k) => (j === k ? v : x)) : r)) });
  }
  const focus = (id, col = 1) =>
    requestAnimationFrame(() => document.getElementById(id + "-" + col)?.focus());
  function key(e, row, j) {
    if (e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && ["Home", "End"].includes(e.key)) {
      e.preventDefault();
      el.blur();
      focus((e.key === "End" ? rows.at(-1) : rows[0])[0], j);
      return;
    }
    if (e.key === "Escape") {
      el.value = row[j];
      el.select();
      return;
    }
    if (e.key === "Tab" || e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") {
      const step = e.key === "ArrowUp" || e.shiftKey ? -1 : 1;
      const idx = rows.indexOf(row) * 4 + j - 1 + step * (e.key === "Tab" ? 1 : 4);
      const target = rows[Math.floor(idx / 4)];
      if (target) {
        e.preventDefault();
        el.blur();
        focus(target[0], (idx % 4) + 1);
      } else if (e.key !== "Tab") {
        e.preventDefault();
        el.blur();
        focus(row[0], j);
      }
      return;
    }
  }
  function paste(e, row, j) {
    const str = e.clipboardData.getData("text/plain").replace(/\r/g, "").replace(/\n$/, "");
    if (!/[\n\t]/.test(str)) return;
    e.preventDefault();
    const block = str.split("\n").map((r) => r.split("\t")),
      start = rows.indexOf(row);
    if (q || block.some((r) => r.length + j > 5) || block.length + start > rows.length) {
      E("絞り込みを解除し、貼付範囲が表内に収まることを確認してください。");
      return;
    }
    if (!confirm(block.length + "行に貼り付けますか？")) return;
    E("");
    patch({
      fields: d.fields.map((r, i) => (block[i - start] ? r.map((x, k) => block[i - start][k - j] ?? x) : r)),
    });
  }
  return (
    <>
      <div className="tools">
        <SearchBox
          {...{ q, set: Q, input }}
          enter={() => {
            if (rows.length) document.getElementById(edit ? rows[0][0] + "-1" : "loc-" + rows[0][0])?.focus();
          }}
          hint="項目名・ID・取得元で検索"
        />
        <small>
          {q ? rows.length + " / " : ""}
          {d.fields.length} 項目
        </small>
        {edit && (
          <button
            onClick={() => {
              const id = "F" + pad(d.fields.length + 1);
              Q("");
              patch({ fields: [...d.fields, [id, "", "担当者入力", "任意", "DISPLAY_ONLY"]] });
              focus(id);
            }}
          >
            <Plus />
            項目追加
          </button>
        )}
      </div>
      {edit && (
        <p className="hint">
          ID で配置を確認　·　Tab で次の列　·　Enter で次の行　·　Ctrl＋Home で先頭　·　Ctrl＋End
          で末尾　·　Esc で取消
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="scroll">
        <table className="fields">
          <thead>
            <tr>
              {["ID", "項目名", "取得元", "制約", "送信先"].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row[0]} className={selected === row[0] ? "marked" : ""}>
                {row.map((v, j) => (
                  <td key={j}>
                    {j === 0 ? (
                      <button
                        className="loc"
                        id={"loc-" + v}
                        aria-label={v + " の配置を確認"}
                        onClick={() => showDesign(v)}
                      >
                        {v}
                      </button>
                    ) : edit ? (
                      <input
                        key={v}
                        aria-label={row[0] + " " + ["", "項目名", "取得元", "制約", "送信先"][j]}
                        id={row[0] + "-" + j}
                        defaultValue={v}
                        onFocus={(e) => e.target.select()}
                        onPaste={(e) => paste(e, row, j)}
                        onKeyDown={(e) => key(e, row, j)}
                        onBlur={(e) => {
                          if (e.target.value !== v) change(row[0], j, e.target.value);
                        }}
                      />
                    ) : v === "DISPLAY_ONLY" ? (
                      "送信禁止"
                    ) : (
                      v
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>該当する項目はありません</p>}
      </div>
    </>
  );
}
function App({ initial }) {
  const [db, D] = useState(() => initial || load()),
    [q, Q] = useState(""),
    [filter, F] = useState("すべての状態"),
    [id, I] = useState(() => {
      const id = new URLSearchParams(location.search).get("screen");
      return db?.some((x) => x.id === id) ? id : "";
    }),
    [selected, S] = useState(""),
    [tab, T] = useState(0),
    [version, V] = useState(0),
    [notice, N] = useState(""),
    [err, Err] = useState(""),
    [changes, C] = useState(""),
    [dialog, L] = useState(false);
  const input = useRef(null),
    y = useRef(0),
    modal = useRef(null);
  const designer = !team || account.role === "designer";
  const reviewer = !team || account.role === "reviewer";
  const r = db?.find((x) => x.id === id),
    d = version ? r.approved[version - 1] : r?.d,
    canEdit = designer && r && !version && [0, 2].includes(r.st) && !err;
  const { busy, submit, panel, action, hasDrafts, openLedger, hold, finish } = useWrites({
    refKey,
    load,
    db,
    D,
    r,
    id,
    Err,
    err,
    N,
  });
  const edit = canEdit && !action;
  const matches = db
    ?.slice()
    .sort((a, b) => a.id.localeCompare(b.id, "ja", { numeric: true }))
    .filter(
      (x) =>
        (filter === "すべての状態" || statuses[x.st] === filter) &&
        [x.id, x.d.title, x.d.owner, statuses[x.st]].join(" ").toLowerCase().includes(q.trim().toLowerCase()),
    );
  useEffect(() => {
    function hot(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !dialog) {
        e.preventDefault();
        if (id) T(1);
        requestAnimationFrame(() => {
          input.current?.focus();
          input.current?.select();
        });
      }
    }
    window.addEventListener("keydown", hot);
    return () => window.removeEventListener("keydown", hot);
  }, [id, dialog]);
  useEffect(() => {
    if (dialog) modal.current?.showModal();
  }, [dialog]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => N(""), 3000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  function open(row, v = 0) {
    S("");
    if (!id) y.current = window.scrollY;
    openLedger();
    I(row.id);
    V(v);
    T(row.st === 2 && !v ? 3 : 0);
    C("");
    window.scrollTo(0, 0);
  }
  function back() {
    S("");
    if (location.search) history.replaceState(null, "", location.pathname);
    if (err || busy) return;
    I("");
    V(0);
    requestAnimationFrame(() => scrollTo(0, y.current));
  }
  function save(row, message = "") {
    return submit(row, { action: true, message });
  }
  function patch(delta) {
    if (edit) return submit({ ...r, d: { ...d, ...delta } });
  }
  function revise() {
    if (
      save(
        {
          ...r,
          v: r.v + 1,
          st: 0,
          d: { ...d, approvedAt: undefined, approvedBy: undefined, review: undefined, note: "", answer: "" },
        },
        "改訂用の下書きを作成しました",
      )
    )
      T(0);
  }
  function create(e) {
    e.preventDefault();
    const data = new FormData(e.target),
      id = String(data.get("id")).trim().toUpperCase(),
      title = String(data.get("title")).trim();
    if (!id || !title || db.some((x) => x.id === id)) {
      C("未使用の画面IDと名称を入力してください");
      return;
    }
    const row = {
      id,
      st: 0,
      v: 1,
      approved: [],
      d: {
        id,
        title,
        t: 2,
        owner: "",
        purpose: "",
        permission: "",
        fields: [],
        event: "",
        when: "",
        success: "",
        fail: "",
        test: "",
        to: "",
        note: "",
        answer: "",
      },
    };
    if (submit(row)) {
      L(false);
      open(row);
    }
  }
  const form = (k, label, area = false) => (
    <Input name={label} value={d[k]} disabled={!edit} large={area} onChange={(v) => patch({ [k]: v })} />
  );
  async function download() {
    let src;
    try {
      src = await images(d);
    } catch {
      N("画像を取得できないため出力を中止しました");
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([handoff(d, version, src)], {
        type: "text/html",
      }),
    );
    a.download = id + "-v" + version + ".html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const issues = d
    ? [
        ...pending(d),
        ...(inspect(d.contract?.links || [], null, d.fields).some(Boolean) ? ["API対応の不整合を解消"] : []),
        ...(!d.purpose.trim() || !d.permission.trim() || !d.owner.trim()
          ? ["概要の目的・権限・担当を入力"]
          : []),
        ...(!d.fields.length || d.fields.some((f) => f.some((x) => !x.trim())) ? ["項目の未入力を解消"] : []),
        ...(["event", "when", "success", "fail", "test", "to"].some((k) => !d[k].trim())
          ? ["イベントの各条件を入力"]
          : []),
        ...(d.note && !d.answer.trim() ? ["指摘に回答"] : []),
      ]
    : [];
  return (
    <>
      <header>
        <div className="shell">
          <div className="brand">
            <Layers />
            Screen Spec
          </div>
          <span className="slash">/</span>
          <span className="project">{team ? account.project : projectName}</span>
          <span className="grow" />
          {hold && (
            <button type="button" onClick={finish}>
              入力完了
            </button>
          )}
          <span className="save" role="status" aria-live="polite">
            {err || !db ? (
              <>
                <CloudOff />
                保存停止
              </>
            ) : hold ? (
              hold === "ime" ? (
                "変換中・未保存"
              ) : (
                "編集中・未保存"
              )
            ) : busy ? (
              "保存中…"
            ) : hasDrafts ? (
              "未確定あり"
            ) : (
              <>
                <Check />
                {team ? "共有保存" : localToken ? localLabel + "保存" : "ブラウザ保存"}
              </>
            )}
          </span>
        </div>
      </header>
      <main className="shell">
        {team && (
          <div className="account25">
            <span>
              {account.project}　{account.user} ·{" "}
              {{ designer: "設計者", reviewer: "レビュアー", reader: "閲覧者" }[account.role]}
            </span>
            <button
              disabled={busy}
              onClick={async () => {
                try {
                  await request("logout", {});
                  location.reload();
                } catch {
                  N("ログアウトできません。通信を確認してください");
                }
              }}
            >
              ログアウト
            </button>
          </div>
        )}
        {panel}
        {!db ? (
          <p>台帳を読み込めません。再読込してください。</p>
        ) : !id ? (
          <>
            <div className="heading">
              <h1>画面台帳</h1>
              <span className="count">{db.length}</span>
              <span className="grow" />
              <button
                hidden={!designer}
                disabled={busy || !!err}
                className="primary"
                onClick={() => {
                  C("");
                  L(true);
                }}
              >
                <Plus />
                画面を作成
              </button>
            </div>
            <div className="tools">
              <SearchBox
                q={q}
                set={Q}
                input={input}
                enter={() => {
                  if (!busy && matches.length) open(matches[0]);
                }}
                hint="画面名・ID・担当者で検索"
              />
              <Select
                label="状態で絞り込み"
                options={["すべての状態", ...statuses]}
                value={filter}
                onChange={F}
              />
            </div>
            <div className="ledger">
              <div className="row labels">
                <span>画面ID</span>
                <span>画面名</span>
                <span>設計担当</span>
                <span>作業版</span>
                <span>状態</span>
                <span>承認版</span>
              </div>
              {matches.map((x) => {
                const Icon = symbols[x.d.t] || Layers,
                  n = x.approved.length;
                return (
                  <div key={x.id} className="row item">
                    <code>{x.id}</code>
                    <button className="title" disabled={busy} onClick={() => open(x)}>
                      <i className={"glyph g" + x.d.t}>
                        <Icon />
                      </i>
                      {x.d.title || "名称未入力"}
                    </button>
                    <span className="owner">
                      <i className="person p0">{x.d.owner[0] || "–"}</i>
                      {x.d.owner || "未割当"}
                    </span>
                    <span className="version">
                      <span className="mobileLabel">作業 </span>v{x.v}
                    </span>
                    <Status st={x.st} />
                    {n ? (
                      <button
                        className="approved"
                        aria-label={x.id + " 承認版 v" + n}
                        onClick={() => open(x, n)}
                      >
                        <span className="mobileLabel">承認</span>v{n}
                        <ExternalLink />
                      </button>
                    ) : (
                      <span className="none">—</span>
                    )}
                  </div>
                );
              })}
              {!db.length ? (
                <div className="empty">「画面を作成」から最初の仕様書を追加できます。</div>
              ) : (
                !matches.length && (
                  <div className="empty">
                    該当する画面がありません
                    <button
                      onClick={() => {
                        Q("");
                        F("すべての状態");
                      }}
                    >
                      検索を解除
                    </button>
                  </div>
                )
              )}
            </div>
            <footer>
              {matches.length} / {db.length} 画面　·　
              {team
                ? "チーム共有"
                : localToken
                  ? "先行版　" + localLabel + "に保存"
                  : "先行版　データはこのブラウザに保存"}
            </footer>
          </>
        ) : (
          <>
            <button disabled={!!err || busy} className="back" onClick={back}>
              <ChevronLeft />
              画面台帳
            </button>
            <div className="heading detail">
              <code>{id}</code>
              <h1>{d.title}</h1>
              {version ? (
                <span className="status st3">
                  <LockKeyhole />
                  承認版 v{version}
                </span>
              ) : (
                <>
                  <small>作業版 v{r.v}</small>
                  <Status st={r.st} />
                </>
              )}
              <span className="grow" />
              {version ? (
                <button onClick={download}>
                  <Download />
                  HTMLを取得
                </button>
              ) : r.st === 3 ? (
                <>
                  <button onClick={() => open(r, r.approved.length)}>承認版 v{r.approved.length}</button>
                  {designer && (
                    <button disabled={busy || !!err} onClick={revise}>
                      改訂を開始
                    </button>
                  )}
                </>
              ) : r.approved.length > 0 ? (
                <button onClick={() => open(r, r.approved.length)}>承認版 v{r.approved.length}</button>
              ) : null}
            </div>
            {version > 0 && (
              <div className="stamp">
                <ShieldCheck />
                読取専用　·　承認記録 v{version}　·　{team ? d.approvedBy : "模擬承認"}
                {r.approved.length > 1 && (
                  <Select
                    label="承認履歴"
                    options={r.approved.map((_, i) => "v" + (i + 1))}
                    value={"v" + version}
                    onChange={(s) => {
                      S("");
                      T(0);
                      V(Number(s.slice(1)));
                    }}
                  />
                )}
              </div>
            )}
            <nav>
              {tabs.map((x, i) => (
                <button
                  key={x}
                  aria-pressed={tab === i}
                  onClick={() => {
                    S("");
                    T(i);
                  }}
                >
                  {x}
                </button>
              ))}
            </nav>
            <div className="mobile">
              <Select
                value={tabs[tab]}
                options={tabs}
                label="表示内容"
                onChange={(s) => {
                  S("");
                  T(tabs.indexOf(s));
                }}
              />
            </div>
            {tab === 0 ? (
              <div className="overview">
                <div style={{ minWidth: 0 }}>
                  <Picture
                    key={id + "-" + version + "-img"}
                    {...{ edit, patch, selected }}
                    doc={d}
                    rev={version || r.v}
                    onPick={(key) => {
                      S(key);
                      T(1);
                    }}
                  />{" "}
                </div>
                <section className="info">
                  <h2>画面情報</h2>
                  {edit && (
                    <p className="hint25">
                      {team
                        ? "変換後、入力完了ボタンがあれば押して共有保存を確認してください。"
                        : "入力はこの端末に自動保存します。"}
                    </p>
                  )}
                  <div className="grid">
                    {form("title", "画面名")}
                    {form("owner", "設計担当")}
                    {form("permission", "利用権限")}
                    {form("purpose", "目的", true)}
                  </div>
                </section>
                <Contract key={id + "-" + version} {...{ d, edit, patch }} />
              </div>
            ) : tab === 1 ? (
              <Fields
                selected={selected}
                showDesign={(key) => {
                  S(key);
                  T(0);
                }}
                key={id + version}
                {...{ d, edit, patch, input }}
              />
            ) : tab === 2 ? (
              <section>
                <h2>
                  イベント定義　<code>E01</code>
                </h2>
                <div className="grid">
                  {form("event", "イベント名")}
                  {form("when", "実行条件")}
                  {form("to", "遷移先・終了条件")}
                  {form("success", "成功時", true)}
                  {form("fail", "失敗・復帰", true)}
                  {form("test", "受入例", true)}
                </div>
              </section>
            ) : (
              <section>
                <h2>{version ? "承認記録" : "レビュー"}</h2>
                {d.note && (
                  <>
                    <p>指摘　{d.note}</p>
                    {form("answer", "対応内容", true)}
                  </>
                )}
                {!version &&
                  issues.map((x) => (
                    <p key={x} className="warning">
                      {x}
                    </p>
                  ))}
                {!version && r.st !== 3 && r.v > 1 && (
                  <p>
                    前の承認版との差分　　
                    {[
                      "title",
                      "purpose",
                      "permission",
                      "owner",
                      "fields",
                      "pages",
                      "contract",
                      "event",
                      "when",
                      "success",
                      "fail",
                      "test",
                      "to",
                    ]
                      .filter((k) => JSON.stringify(d[k]) !== JSON.stringify(r.approved.at(-1)[k]))
                      .map(
                        (k) =>
                          ({
                            title: "画面名",
                            owner: "担当",
                            purpose: "目的",
                            permission: "権限",
                            fields: "項目",
                            pages: "画像・枠",
                            contract: "API対応",
                            event: "イベント",
                            when: "条件",
                            success: "成功時",
                            fail: "失敗時",
                            test: "受入例",
                            to: "遷移先",
                          })[k],
                      )
                      .join("、") || "なし"}
                  </p>
                )}
                {version || r.st === 3 ? (
                  <p>
                    承認済み　v{version || r.v}　·　レビュー担当　{team ? d.approvedBy : "未認証（模擬）"}
                  </p>
                ) : edit ? (
                  <button
                    className="primary"
                    disabled={busy || !!issues.length || !d.title.trim() || (team && !account.canSubmit)}
                    onClick={() => {
                      if (save({ ...r, st: 1 }, "レビュー中になりました")) {
                        C("");
                      }
                    }}
                  >
                    {team && !account.canSubmit ? "承認者未設定" : "レビューに提出"}
                  </button>
                ) : !reviewer || r.st !== 1 || err ? (
                  <p>{r.st === 1 ? "レビュー担当者の確認待ちです。" : "閲覧のみ"}</p>
                ) : (
                  <>
                    {!team && <p>レビュアーとしての操作を模擬します。実際の承認権限は確認しません。</p>}
                    <Input name="確認結果・差戻し理由" large value={changes} onChange={C} />
                    <div className="tools">
                      <button
                        disabled={busy || !changes.trim()}
                        onClick={() => {
                          if (save({ ...r, st: 2, d: { ...d, note: changes, answer: "" } })) C("");
                        }}
                      >
                        差戻し
                      </button>
                      <button
                        disabled={busy || !changes.trim() || !!issues.length}
                        className="primary"
                        onClick={async () => {
                          let pinned;
                          try {
                            pinned = await freeze(d);
                          } catch {
                            N("画像を取得できないため承認を中止しました");
                            return;
                          }
                          const snapshot = structuredClone({
                            ...d,
                            pages: pinned,
                            review: changes,
                            approvedAt: new Date().toISOString(),
                          });
                          if (
                            save(
                              { ...r, st: 3, d: snapshot, approved: [...r.approved, snapshot] },
                              "承認版を固定しました",
                            )
                          ) {
                            C("");
                          }
                        }}
                      >
                        承認を確定
                      </button>
                    </div>
                  </>
                )}
                {team && <History key={id + "-" + r.rev} id={id} />}
                {(version || r.st === 3) && d.review && <p>{d.review}</p>}
              </section>
            )}
            <footer>
              {team
                ? "チーム共有"
                : localToken
                  ? "先行版　·　" + localLabel + "に保存"
                  : "先行版　·　このブラウザに保存"}
            </footer>
          </>
        )}
        {notice && <div role="status">{notice}</div>}
        {dialog && (
          <dialog ref={modal} onCancel={() => L(false)}>
            <form onSubmit={create}>
              <div className="heading">
                <h2>画面を作成</h2>
                <span className="grow" />
                <button aria-label="閉じる" type="button" onClick={() => L(false)}>
                  <X />
                </button>
              </div>
              <label>
                画面ID
                <input
                  name="id"
                  required
                  autoFocus
                  pattern="[A-Za-z][A-Za-z0-9_-]{1,19}"
                  defaultValue={"S" + pad(db.length + 1)}
                />
              </label>
              <label>
                画面名
                <input required name="title" />
              </label>
              {changes && <p role="alert">{changes}</p>}
              <button className="primary">作成</button>
            </form>
          </dialog>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<Workspace App={App} />);
