import { createContext, type ComponentType, type ReactNode } from "react";

type Row = { id: string; name: string; group?: string; route?: string; count: number };
type DirectoryProps = {
  rows: Row[];
  groups: string[];
  query: string;
  group: string;
  onSearch: (value: string) => void;
  onGroup: (value: string) => void;
  onOpen: (id: string) => void;
  onProblems: (id: string) => void;
};
export type InspectorProps = {
  definition: string;
  evidence: ReactNode;
  condition?: string;
  constraints: string[];
  apis: string[];
};
type Design = {
  Directory: ComponentType<DirectoryProps>;
  Layout: ComponentType<{ editor: ReactNode; side: ReactNode }>;
  Fields: ComponentType<{ title: ReactNode; body: ReactNode; channel: ReactNode; timing: ReactNode }>;
  Preview: ComponentType<{ subject: string; content: string; channel: string; timing: string }>;
  Inspector: ComponentType<InspectorProps>;
};

const standard: Design = {
  Directory: StandardDirectory,
  Layout: ({ editor, side }) => (
    <div className="notice-workspace">
      {editor}
      {side}
    </div>
  ),
  Fields: ({ title, body, channel, timing }) => (
    <>
      {title}
      {body}
      {channel}
      {timing}
    </>
  ),
  Preview: ({ subject, content, channel, timing }) => (
    <section className="notice-side" aria-label="表示プレビュー">
      <h2>表示プレビュー</h2>
      <p>
        {channel} · {timing}
      </p>
      <article>
        <h3>{subject || "タイトル未入力"}</h3>
        <div>{content || "本文未入力"}</div>
      </article>
    </section>
  ),
  Inspector: ({ definition, evidence, condition, constraints, apis }) => (
    <>
      <p>
        静的定義　<strong>{definition}</strong>
      </p>
      {evidence}
      {condition && (
        <>
          <h3>表示条件</h3>
          <code>{condition}</code>
        </>
      )}
      {constraints.length > 0 && (
        <>
          <h3>入力制約</h3>
          {constraints.map((v, i) => (
            <p key={i}>{v}</p>
          ))}
        </>
      )}
      {apis.length > 0 && (
        <>
          <h3>関連API</h3>
          {apis.map((a) => (
            <p key={a}>{a}</p>
          ))}
        </>
      )}
    </>
  ),
};

// Only app-owned components may be registered. Resolve once at the entry point.
export function createDesignRegistry(designs: Record<string, Partial<Design>>) {
  const entries = new Map(
    Object.entries(designs).map(([key, overrides]) => [key, { ...standard, ...overrides }]),
  );
  return (id?: string) => (id ? (entries.get(id) ?? standard) : standard);
}
export const ViewerDesign = createContext(standard);

function StandardDirectory({
  rows,
  groups,
  group,
  query,
  onSearch,
  onGroup,
  onOpen,
  onProblems,
}: DirectoryProps) {
  return (
    <>
      <div className="directory-filter">
        <input
          type="search"
          value={query}
          onChange={(e) => onSearch(e.target.value)}
          aria-label="一覧を検索"
          placeholder="画面名・ID・経路で検索"
        />
        <select aria-label="グループ" value={group} onChange={(e) => onGroup(e.target.value)}>
          <option value="">すべてのグループ</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        {(group || query) && (
          <>
            <button
              className="link"
              onClick={() => {
                onSearch("");
                onGroup("");
              }}
            >
              一覧の絞り込みを解除
            </button>
            <span role="status">{rows.length}件</span>
          </>
        )}
      </div>
      <div className="table-scroll">
        <table aria-label="画面一覧">
          <thead>
            <tr>
              <th>画面名</th>
              <th>グループ</th>
              <th>経路</th>
              <th>診断</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td>
                  <button onClick={() => onOpen(s.id)}>{s.name || s.id}</button>
                  <code>{s.id}</code>
                </td>
                <td>{s.group ?? "その他"}</td>
                <td>
                  <code>{s.route ?? "—"}</code>
                </td>
                <td>
                  {s.count ? <button onClick={() => onProblems(s.id)}>{s.count}件</button> : <span>0件</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
