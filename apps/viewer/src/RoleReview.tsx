import { createCompiledRuntime, type ScreenIr } from "@screen-spec/core/runtime";
import { useState } from "react";

const roles = [
  { id: "R1", name: "未割当", description: "利用者なし", userCount: 0, permissionCount: 0 },
  { id: "R2", name: "確認者", description: "ユーザー情報の参照", userCount: 1, permissionCount: 1 },
];
const permissions = [{ id: "P1", resource: "users", action: "read", effect: "allow" }];

export function RoleReview({ ir }: { ir: ScreenIr }) {
  return ir.name === "RoleList" ? <RoleList ir={ir} /> : <RoleDetail ir={ir} />;
}

function RoleList({ ir }: { ir: ScreenIr }) {
  const [session] = useState(() => {
    const rt = createCompiledRuntime(ir, { roleRows: roles });
    rt.send("loadedButton");
    return rt;
  });
  const [rows, setRows] = useState(roles);
  const [error, setError] = useState("");
  const [reverse, setReverse] = useState(false);
  function request(sort: boolean) {
    const output = session.send(sort ? "sortButton" : "searchButton");
    if (!output || !output[0]) {
      setError("Role名は50文字以内で入力してください。");
      return;
    }
    const [{ id, args }] = output;
    const matches = roles.filter((role) => role.name.includes(String(args[0])));
    const descending = sort ? !reverse : reverse;
    if (descending) matches.reverse();
    session.reply(id, { kind: "success", result: { data: matches, total: matches.length } });
    session.send(matches.length ? "loadedButton" : "emptyButton");
    setRows(matches);
    setReverse(descending);
    setError("");
  }
  return (
    <section aria-label="Roleの検索">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          request(false);
        }}
      >
        <label>
          Role名
          <input
            disabled={!rows.length}
            onChange={(e) => {
              session.send("keyword", { value: e.currentTarget.value });
              setError("");
            }}
          />
        </label>
        <button disabled={!rows.length} type="submit">
          検索する
        </button>
        <button disabled={!rows.length} type="button" onClick={() => request(true)}>
          並べ替え
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {!rows.length && <p role="status">該当なし。「初期状態に戻す」で検索をやり直せます。</p>}
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <button
              onClick={() => {
                if (session.send("row.open", { key: [row.id] }) === false) return;
                const selected = session.snapshot().data.selectedId;
                if (typeof selected === "string" && selected)
                  location.assign("?screen=role-detail&roleId=" + encodeURIComponent(selected));
              }}
            >
              {String(session.read("row.name", [row.id]))}の詳細
            </button>
            <span>
              {" "}
              利用者 {String(session.read("row.userCount", [row.id]))}人 · Permission{" "}
              {String(session.read("row.permissionCount", [row.id]))}件
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RoleDetail({ ir }: { ir: ScreenIr }) {
  const [session] = useState(() => {
    const roleId = new URLSearchParams(location.search).get("roleId") ?? "R2";
    const role = roles.find((row) => row.id === roleId);
    if (!role) return;
    const rt = createCompiledRuntime(ir, { roleId, permissionRows: [] });
    const requests = rt.send("fetchButton");
    if (!requests || requests[0]?.args[0] !== roleId) return;
    rt.reply(requests[0].id, {
      kind: "success",
      result: { data: role, permissions: role.permissionCount ? permissions : [] },
    });
    if (rt.send("loadedButton") !== false) return rt;
  });
  const [notice, setNotice] = useState(false);
  if (!session)
    return (
      <p role="alert">
        指定されたRoleの模擬データがありません。<a href="?screen=role-list">一覧へ戻る</a>
      </p>
    );
  return (
    <section aria-label="Roleの概要">
      <h2>{String(session.read("name"))}</h2>
      <p>{String(session.read("description"))}</p>
      <p>
        利用者 {String(session.read("userCount"))}人 · Permission {String(session.read("permissionCount"))}件
      </p>
      {permissions.map(
        ({ id }) =>
          session.read("permission.resource", [id]) !== undefined && (
            <p key={id}>
              {["resource", "actionName", "effect"]
                .map((field) => String(session.read("permission." + field, [id])))
                .join(" / ")}
            </p>
          ),
      )}
      {session.read("showUsersButton") !== undefined && (
        <button onClick={() => setNotice(session.send("showUsersButton") !== false)}>
          このRoleのユーザーを見る
        </button>
      )}
      {notice && (
        <p role="status">
          Role IDと利用者APIの絞り込み値の対応は未定です。
          <a href="?screen=user-list">絞り込まずにユーザー一覧を開く</a>
        </p>
      )}
      <button
        onClick={() => {
          if (session.send("backButton") !== false) location.assign("?screen=role-list");
        }}
      >
        一覧へ戻る
      </button>
    </section>
  );
}
