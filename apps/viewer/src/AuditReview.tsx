import { navigateScreen } from "./navigation";
import { createCompiledRuntime, type ScreenIr } from "@screen-spec/core/runtime";
import { useState } from "react";

const records = Array.from({ length: 22 }, (_, i) => ({
  id: "E" + (i + 1),
  occurredAt: "2026-12-" + String(i + 1).padStart(2, "0") + "T09:00:00Z",
  actor: i % 2 ? "山田 太郎 (U02)" : "佐藤 葵 (U01)",
  action: i % 3 ? "更新" : "参照",
  target: "ユーザー " + (i + 1),
}));

export function AuditReview({ ir }: { ir: ScreenIr }) {
  const [session] = useState(() => {
    const rt = createCompiledRuntime(ir, {
      auditRows: [...records].reverse().slice(0, 20),
      auditTotal: records.length,
    });
    rt.send("loadedButton");
    return rt;
  });
  const [snapshot, setSnapshot] = useState(() => session.snapshot());
  const [ascending, setAscending] = useState(false);
  const [fail, setFail] = useState(false);
  const [error, setError] = useState("");
  const { auditRows, auditPage, auditPageSize, auditTotal } = snapshot.data;
  const current = Number(auditPage);
  const size = Number(auditPageSize);
  const pages = Math.max(1, Math.ceil(Number(auditTotal) / size));
  function request(button: string, target?: number) {
    if (target !== undefined) session.send("pageInput", { value: target });
    const output = session.send(button);
    if (!output || !output[0]) {
      setError("検索条件を確認してください");
      return;
    }
    const [{ id, args }] = output;
    if (fail) {
      session.reply(id, { kind: "failure" });
      setError(session.snapshot().messages.at(-1) ?? "取得失敗");
      setFail(false);
      return;
    }
    const [actor, dateFrom, page] = args;
    const rows = records.filter(
      (row) => row.actor.includes(String(actor)) && row.occurredAt.slice(0, 10) >= String(dateFrom),
    );
    const next = button === "sortButton" ? !ascending : ascending;
    if (!next) rows.reverse();
    // A changed filter can remove the current page before a sort or page request.
    const actualPage = Math.min(Number(page), Math.max(1, Math.ceil(rows.length / size)));
    const start = (actualPage - 1) * size;
    const result = {
      data: rows.slice(start, start + size),
      page: actualPage,
      pageSize: size,
      total: rows.length,
    };
    if (session.reply(id, { kind: "success", result }) === false) {
      session.reply(id, { kind: "failure" });
      setError("応答を確認してください");
      return;
    }
    setAscending(next);
    setError("");
    setSnapshot(session.snapshot());
  }
  const columns = ir.views.find((view) => view.id === "row")!.children;
  return (
    <section aria-label="監査ログの検索">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          request("searchButton");
        }}
      >
        <label>
          操作者{" "}
          <input
            placeholder="氏名またはID"
            onChange={(e) => session.send("actor", { value: e.currentTarget.value })}
          />
        </label>{" "}
        <label>
          開始日{" "}
          <input type="date" onChange={(e) => session.send("dateFrom", { value: e.currentTarget.value })} />
        </label>{" "}
        <button type="submit">検索する</button>
        <p>
          <label>
            <input type="checkbox" checked={fail} onChange={(e) => setFail(e.currentTarget.checked)} />
            次の取得を失敗させる
          </label>
        </p>
      </form>
      {error && <p role="alert">{error}</p>}
      <p role="status">
        {String(auditTotal)}件 · {current} / {pages} ページ · 日時{ascending ? "昇順" : "降順"}
      </p>
      <button onClick={() => request("sortButton")}>並べ替え</button>{" "}
      <button disabled={current <= 1} onClick={() => request("pageButton", current - 1)}>
        前へ
      </button>{" "}
      <button disabled={current >= pages} onClick={() => request("pageButton", current + 1)}>
        次へ
      </button>
      <div style={{ overflowX: "auto" }}>
        <table className="fields">
          <thead>
            <tr>
              {columns.map((v) => (
                <th key={v.id} scope="col">
                  {v.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(auditRows as typeof records).map((row) => (
              <tr key={row.id}>
                {columns.map((v) => (
                  <td key={v.id}>{String(session.read("row." + v.id, [row.id]))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {session.read("empty") !== undefined && <p>{String(session.read("empty"))}</p>}
      <button
        onClick={() => {
          if (session.send("navigationButton") !== false) navigateScreen("?screen=user-list");
        }}
      >
        ユーザー一覧
      </button>
    </section>
  );
}
