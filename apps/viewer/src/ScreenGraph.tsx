import { useEffect, useId, useMemo, useRef, useState } from "react";
import "./screen-graph.css";
import { renderMermaid } from "./mermaid-loader";
import type { ScreenView } from "./screen-view";

type GraphScreen = Pick<ScreenView, "id" | "name"> & { transitions?: ScreenView["transitions"] };

function quote(text: string) {
  return text.replace(/[#"<>&|\n\r]/g, (c) => "#" + c.charCodeAt(0) + ";");
}

function graphModel(screens: GraphScreen[]) {
  const known = new Map(screens.map((s) => [s.id, s.name || s.id]));
  const nodes = new Map<string, string>();
  const lines = ["flowchart LR"];
  function node(id: string) {
    const existing = nodes.get(id);
    if (existing) return existing;
    const key = "s" + nodes.size;
    nodes.set(id, key);
    lines.push("  " + key + '["' + quote(known.get(id) ?? id) + '"]' + (known.has(id) ? "" : ":::unknown"));
    return key;
  }
  const edges = screens.flatMap((s) =>
    (s.transitions ?? []).map((t) => {
      const trigger = t.trigger || t.key;
      if (t.to) lines.push("  " + node(s.id) + ' -->|"' + quote(trigger) + '"| ' + node(t.to));
      return { from: s.id, source: s.name || s.id, trigger, to: t.to, target: known.get(t.to) };
    }),
  );
  lines.push("  classDef unknown stroke-dasharray: 4 4;");
  return {
    edges,
    chart: nodes.size ? lines.join("\n") : "",
    missing: screens.filter((s) => !s.transitions).map((s) => s.name || s.id),
    empty: screens.filter((s) => s.transitions?.length === 0).map((s) => s.name || s.id),
  };
}

export function ScreenGraph({
  screens,
  onNavigate,
}: {
  screens: GraphScreen[];
  onNavigate: (id: string) => void;
}) {
  const { edges, chart, missing, empty } = useMemo(() => graphModel(screens), [screens]);
  return (
    <>
      {missing.length > 0 && <p className="muted">遷移情報未取得　{missing.join("、")}</p>}
      {empty.length > 0 && <p className="muted">遷移先なし　{empty.join("、")}</p>}
      {edges.length > 0 && (
        <details className="diagram-alternative" open>
          <summary>遷移先を開く（{edges.length}件）</summary>
          <ul className="graph-routes" aria-label="画面間遷移の一覧">
            {edges.map(({ from, source, trigger, to, target }, index) => (
              <li key={index} data-from={from} data-to={to}>
                <span>
                  {source} <code>{trigger}</code>
                </span>
                <span aria-hidden="true">→</span>
                {target ? (
                  <button
                    className="link"
                    id={"route-" + index}
                    aria-label={source + "から " + trigger + " で " + target + "へ"}
                    onClick={() => onNavigate(to)}
                  >
                    {target}
                  </button>
                ) : (
                  <span>参照先不明（{to || "未指定"}）</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {chart && <Diagram key={chart} chart={chart} />}
    </>
  );
}

function Diagram({ chart }: { chart: string }) {
  const id = useId().replace(/:/g, "_");
  const frame = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setOverflow(el.scrollWidth > el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [svg]);

  useEffect(() => {
    let cancelled = false;
    renderMermaid("graph_" + id, chart)
      .then(({ svg }) => {
        if (!cancelled) setSvg(svg);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [chart, id]);

  return (
    <>
      {error ? <p className="badge badge-ng">画面遷移図の描画に失敗しました: {error}</p> : null}
      {!error && !svg ? (
        <p className="muted" role="status">
          画面遷移図を読み込み中…
        </p>
      ) : null}
      {svg ? (
        <>
          {overflow && <p className="muted">図は左右にスクロールできます。上の一覧から遷移先を開けます。</p>}
          <div
            className="diagram"
            ref={frame}
            tabIndex={overflow ? 0 : undefined}
            role="img"
            aria-label="画面間遷移図"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </>
      ) : null}
    </>
  );
}
