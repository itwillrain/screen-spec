import React, { useState, useEffect, useRef, useCallback } from "react";
import { saveGate, observeComposition } from "../storage/editor-src/save-policy.mjs";
import {
  ledgerVersion,
  localLabel,
  localToken,
  team,
  request,
  identify,
  account,
  applied,
} from "./session.mjs";
const enc = new TextEncoder();
function base64(bytes) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}
const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function seal(key, name, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(name) },
    key,
    enc.encode(text),
  );
  return JSON.stringify({ iv: base64(iv), sealed: base64(new Uint8Array(data)) });
}
async function openDraft(key, name, item) {
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes(item.iv), additionalData: enc.encode(name) },
    key,
    bytes(item.sealed),
  );
  return JSON.parse(new TextDecoder().decode(data));
}
export function Workspace({ App }) {
  const [db, set] = useState(null),
    [message, msg] = useState("接続中…");
  async function enter(user) {
    identify(user);
    const { secret } = await request("draft-key");
    user.draftKey = await crypto.subtle.importKey("raw", bytes(secret), "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    const rows = await request("rows");
    applied(rows);
    set(rows);
  }
  useEffect(() => {
    if (localToken) {
      request("rows")
        .then(set)
        .catch(() =>
          msg(localLabel + "を読み込めません。未保存です。起動中の案件と権限を確認して再読込してください。"),
        );
    } else if (team)
      request("session")
        .then(enter)
        .catch(() => msg(""));
  }, []);
  if (localToken && !db)
    return (
      <main className="shell" role="alert">
        {message}
      </main>
    );
  if (!team && !localToken) return <App />;
  if (db) return <App initial={db} />;
  return (
    <main className="shell login25">
      <section>
        <h1>Screen Spec</h1>
        <h2>チームにログイン</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget));
            msg("接続中…");
            try {
              await enter(await request("login", data));
            } catch {
              msg("接続先・ユーザー名・パスワードを確認してください");
            }
          }}
        >
          <label>
            ユーザー名
            <input name="user" autoComplete="username" required />
          </label>
          <label>
            パスワード
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button className="primary" disabled={message === "接続中…"}>
            ログイン
          </button>
          {message && <p role="status">{message}</p>}
        </form>
      </section>
    </main>
  );
}
export function History({ id }) {
  const [log, set] = useState([]),
    [error, E] = useState(false);
  return (
    <details
      className="log25"
      onToggle={(e) => {
        if (e.currentTarget.open)
          request("history?id=" + encodeURIComponent(id))
            .then(set)
            .catch(() => E(true));
      }}
    >
      <summary>変更履歴</summary>
      {error
        ? "取得できません"
        : log.map(({ row, user, at }) => (
            <details key={row.rev}>
              <summary>
                v{row.v} · 保存 {row.rev}　{user}　{new Date(at).toLocaleString("ja-JP")}
              </summary>
              <pre>{JSON.stringify(row.d, null, 2)}</pre>
            </details>
          ))}
    </details>
  );
}
function download(row) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(row, null, 2)], { type: "application/json" }));
  link.download = row.id + "-draft.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}
export function useWrites({ refKey, load, db, D, r, id, Err, err, N }) {
  const scope = "ss:pending:" + JSON.stringify([refKey, account?.project, account?.user]) + ":";
  const state = useRef({}),
    [busy, B] = useState(false),
    [inbox, update] = useState([]),
    [net, netMsg] = useState("");
  const [failed, setFailed] = useState(false),
    [transition, setTransition] = useState(false);
  const [gate] = useState(saveGate);
  const [hold, setHold] = useState("");
  const observer = useRef(null);
  const baseline = useRef(ledgerVersion());
  function openLedger() {
    baseline.current = ledgerVersion();
  }
  useEffect(() => {
    if (!team) return;
    // The gate must pause in capture phase. Rendering there would restore the
    // previous controlled value before React can read the first input event.
    let timer;
    const detach = observeComposition(document, gate, (reason) => {
      clearTimeout(timer);
      timer = setTimeout(() => setHold(reason), 0);
    });
    observer.current = detach;
    return () => {
      clearTimeout(timer);
      detach();
    };
  }, [gate]);
  const scans = useRef(0);
  const scan = useCallback(async () => {
    const serial = ++scans.current;
    const files = [];
    try {
      for (const key of Object.keys(localStorage).filter((k) => k.startsWith(scope))) {
        try {
          const stored = JSON.parse(localStorage.getItem(key));
          const item = team && stored.sealed ? await openDraft(account.draftKey, key, stored) : stored;
          if (!item?.row?.d) continue;
          if (team && stored.sealed && Date.now() - item.at > 7 * 86400000) {
            localStorage.removeItem(key);
            continue;
          }
          if (team && !stored.sealed)
            netMsg("旧版の平文下書きがあります。回収後に退避分を削除してください。");
          files.push({ ...item, key });
        } catch {
          netMsg("読めない下書きがあります。端末の退避分は保持しています。");
        }
      }
      if (scans.current === serial) update(files);
    } catch {
      netMsg("端末の下書きを読み込めません");
    }
  }, [scope]);
  useEffect(() => {
    function refresh() {
      if (!state.current.running && !state.current.pending) scan();
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [scan]);
  useEffect(() => {
    function leave(e) {
      if (state.current.pending || state.current.running || state.current.failed) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, []);
  function upsert(row) {
    D((old) =>
      old.some((x) => x.id === row.id) ? old.map((x) => (x.id === row.id ? row : x)) : [...old, row],
    );
  }
  async function persist(row, requestId, openedAt) {
    if (team || localToken) return request("rows", { row, requestId, openedAt }, "PUT");
    return navigator.locks.request(refKey, () => {
      const cache = JSON.parse(localStorage.getItem(refKey) || "{}");
      if ((cache[row.id]?.rev || 0) !== (row.rev || 0))
        throw Object.assign(new Error("競合"), { status: 409, current: cache[row.id] });
      const next = { ...row, rev: (row.rev || 0) + 1 };
      cache[row.id] = next;
      localStorage.setItem(refKey, JSON.stringify(cache));
      return next;
    });
  }
  const versions = useRef(new Map());
  async function stash(item) {
    const marker = Symbol();
    versions.current.set(item.key, marker);
    try {
      const text = JSON.stringify({ ...item, before: undefined });
      const data = team ? await seal(account.draftKey, item.key, text) : text;
      if (versions.current.get(item.key) === marker) localStorage.setItem(item.key, data);
      return true;
    } catch {
      return false;
    }
  }
  function remove(key) {
    versions.current.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      netMsg("端末の下書き削除に失敗しました");
    }
  }
  async function flush() {
    if (state.current.running) return state.current.running;
    state.current.running = (async () => {
      while (state.current.pending && (!team || gate.take())) {
        const item = state.current.pending;
        state.current.pending = null;
        try {
          let next;
          try {
            next = await persist(item.row, item.requestId, item.openedAt);
          } catch (first) {
            if (!team || first.status) throw first;
            next = await persist(item.row, item.requestId, item.openedAt);
          }
          if (state.current.pending) {
            state.current.pending.before = next;
            state.current.before = next;
            state.current.pending.row = { ...state.current.pending.row, rev: next.rev };
            stash(state.current.pending);
          } else {
            upsert(next);
            remove(item.key);
            if (item.origin) remove(item.origin);
            if (item.message) N(item.message);
            scan();
          }
        } catch (e) {
          const last = state.current.pending || item;
          state.current.pending = null;
          gate.cancel();
          state.current.failed = last;
          setFailed(true);
          const backed = await stash(last);
          if (e.current) upsert(e.current);
          else if (item.before) upsert(item.before);
          Err(
            (localToken && e.status !== 409
              ? localLabel + "への保存を確認できません。未保存です。"
              : e.status === 412
                ? "保存版が変わりました。最新版を読み込んでください。"
                : e.status === 409 && e.message.startsWith("関連画面")
                  ? e.message
                  : e.status === 409
                    ? "別の更新が先に保存されました。上書きはしていません。"
                    : e.status === 401 || e.status === 403
                      ? "ログイン・権限を確認してください。"
                      : "保存結果を確認できません。") +
              (backed
                ? " 未確定の内容を端末に退避しました。"
                : " 退避にも失敗しました。閉じる前にJSONを保存してください。"),
          );
          scan();
          break;
        }
      }
    })();
    await state.current.running;
    state.current.running = null;
    B(!!state.current.pending);
  }
  function write(row, { action = false, message = "", origin = "" } = {}) {
    if (
      err ||
      state.current.failed ||
      state.current.action ||
      (action && (state.current.running || state.current.pending))
    )
      return false;
    const requestId = crypto.randomUUID(),
      key = state.current.key || scope + requestId;
    state.current.key = key;
    const item = {
      key,
      row,
      requestId,
      openedAt: baseline.current,
      action,
      origin,
      message,
      at: Date.now(),
      before: state.current.before || r,
    };
    state.current.before = item.before;
    state.current.pending = item;
    B(true);
    state.current.action = action;
    setTransition(action);
    void stash(item).then((ok) => {
      if (!ok) netMsg("端末退避不可。保存完了まで閉じないでください。");
    });
    if (!action) upsert(row);
    const start = async () => {
      await flush();
      if (!state.current.running && !state.current.pending) {
        state.current.key = null;
        state.current.before = null;
        state.current.action = false;
        setTransition(false);
      }
    };
    if (team) gate.enqueue(start, action);
    else void start();
    return true;
  }
  useEffect(() => {
    let active = true,
      latestQuery = 0;
    async function refresh() {
      if (!active || state.current.running || state.current.pending || state.current.failed || err) return;
      const generation = state.current.epoch,
        query = ++latestQuery;
      try {
        const latest = team || localToken ? await request("rows") : load();
        if (
          !active ||
          query !== latestQuery ||
          generation !== state.current.epoch ||
          state.current.running ||
          state.current.pending ||
          state.current.failed
        )
          return;
        if (!latest) {
          if (team) netMsg("");
          else Err("台帳の読み込みに失敗しました。");
          return;
        }
        if (team) applied(latest);
        const current = latest.find((row) => row.id === id);
        if (id && (!current || current.rev !== r?.rev)) {
          if (
            current &&
            team &&
            (account.role === "reader" ||
              (account.role === "designer" && r?.st === 1) ||
              (account.role === "reviewer" && r?.st !== 1))
          ) {
            baseline.current = latest.etag;
            D(latest);
            N("最新版を反映しました");
            return;
          }
          Err("別タブまたは他の担当者がこの画面を変更しました。最新版を読み込んでください。");
          return;
        }
        D(latest);
        netMsg("");
      } catch (e) {
        if (!active || query !== latestQuery) return;
        if (localToken) {
          netMsg(localLabel + "に接続できません。保存先を確認してください。");
          return;
        }
        if (
          [401, 403].includes(e.status) &&
          !state.current.running &&
          !state.current.pending &&
          !state.current.failed
        ) {
          location.reload();
          return;
        }
        netMsg("通信停止中。表示は最終取得時点です。");
      }
    }
    function changed(e) {
      if (e.key === refKey || e.key === null) void refresh();
    }
    if (!team && !localToken) window.addEventListener("storage", changed);
    const timer = team ? setInterval(refresh, 5000) : null;
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("storage", changed);
      window.removeEventListener("focus", refresh);
    };
  }, [id, r?.rev, r?.st, err, N, D, Err, load, refKey]);
  function submit(row, opts) {
    if (state.current.pending && row.id !== state.current.pending.row.id) return false;
    state.current.epoch = (state.current.epoch || 0) + 1;
    return write(row, opts);
  }
  const panel = (
    <>
      {net && <p role="status">{net}</p>}
      {err && (
        <div role="alert" className="guard25">
          <span>{err}</span>
          {failed && <button onClick={() => download(state.current.failed.row)}>入力をJSONで保存</button>}
          <button
            onClick={async () => {
              if (
                !state.current.failed ||
                (await stash(state.current.failed)) ||
                confirm("未退避の入力が消えます。再読込しますか？")
              ) {
                state.current.failed = null;
                location.reload();
              }
            }}
          >
            最新版を読み込む
          </button>
        </div>
      )}
      {!busy &&
        !err &&
        inbox.map((item) => {
          const row = item.row,
            current = db?.find((x) => x.id === row.id);
          const same = (current?.rev || 0) === (row.rev || 0);
          const safe =
            (!id || id === row.id) &&
            same &&
            (!team || account.role === "designer") &&
            (!item.action || !current) &&
            (!current || [0, 2].includes(current.st));
          return (
            <section className="guard25" key={item.key}>
              <div>
                <strong>
                  未確定の下書き　{row.id} {row.d.title}
                </strong>
                <p>
                  {new Date(item.at).toLocaleString("ja-JP")} · {team && "端末退避は7日間 · "}
                  {same ? "保存結果を確認してください" : "版が異なるため上書きできません"}
                </p>
              </div>
              <details>
                <summary>入力を確認</summary>
                <pre>{JSON.stringify(row.d, null, 2)}</pre>
              </details>
              {safe && (
                <button
                  onClick={() => {
                    if (confirm("この下書きを確認し、保存しますか？"))
                      submit(current ? { ...current, d: row.d } : row, {
                        action: true,
                        origin: item.key,
                        message: "下書きを復旧しました",
                      });
                  }}
                >
                  下書きを復旧
                </button>
              )}
              <button onClick={() => download(row)}>JSONを保存</button>
              <button
                onClick={() => {
                  if (confirm("端末の退避分だけを削除しますか？")) {
                    remove(item.key);
                    scan();
                  }
                }}
              >
                退避分を削除
              </button>
            </section>
          );
        })}
    </>
  );
  return {
    busy,
    submit,
    panel,
    openLedger,
    hold,
    finish: () => observer.current?.finish(),
    action: transition,
    hasDrafts: inbox.length > 0,
  };
}
