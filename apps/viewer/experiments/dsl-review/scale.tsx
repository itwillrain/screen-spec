import { useEffect, useState } from "react";
import type { CompositionIr } from "@screen-spec/core/runtime";
import type { Revision } from "./compare";
import { Integrated } from "./integrated";
import { SourceDialog, useReviewLocation } from "./navigation";

type Item = { id: string; title: string; kind: "csv" | "weekly" };
type Screen = Item & Revision<CompositionIr> & { ir: CompositionIr };
type Project = { items: Item[]; screens?: Record<string, Screen> };

async function load<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(path);
  return response.json();
}

function Selected({ screen }: { screen: Screen }) {
  const { kind } = screen;
  const { line, close } = useReviewLocation<string>({ [kind]: screen }, kind);
  return (
    <section data-screen={screen.id}>
      <h2>{screen.title}</h2>
      <Integrated name={kind} ir={screen.ir} example={screen} />
      {line !== undefined && <SourceDialog example={screen} line={line} close={close} />}
    </section>
  );
}

function ProjectReview({ project, folder }: { project: Project; folder: string }) {
  const [query, setQuery] = useState("");
  const [id, setId] = useState(project.items[0].id);
  const [selected, setSelected] = useState<Screen>();
  const [failed, setFailed] = useState(false);
  const embedded = project.screens?.[id];
  const screen = embedded ?? (selected?.id === id ? selected : undefined);
  useEffect(() => {
    if (embedded) return;
    let active = true;
    load<Screen>(folder + id + ".json")
      .then((value) => {
        if (active) setSelected(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [id, folder, embedded]);
  const matches = project.items.filter((item) => item.id.includes(query) || item.title.includes(query));
  if (failed) return <p role="alert">読込失敗</p>;
  return (
    <main>
      <h1>統合DSLの性能検証</h1>
      <label>
        画面検索
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && matches.length) setId(matches[0].id);
          }}
        />
      </label>
      <nav aria-label="検索結果" data-count={matches.length} style={{ maxHeight: "10rem", overflow: "auto" }}>
        {matches.map((item) => (
          <button key={item.id} aria-pressed={item.id === id} onClick={() => setId(item.id)}>
            {item.title}
          </button>
        ))}
      </nav>
      {screen && <Selected key={screen.id} screen={screen} />}
    </main>
  );
}

// This entry is only enabled in the benchmark build.
export function Scale() {
  const params = new URLSearchParams(location.search);
  const folder = params.get("size") === "180" ? "./180/" : "./300/";
  const mode = params.get("load");
  const file = mode === "all" || mode === "first" ? mode + ".json" : "index.json";
  const [project, setProject] = useState<Project>();
  useEffect(() => {
    void load<Project>(folder + file).then(setProject);
  }, [folder, file]);
  return project && <ProjectReview project={project} folder={folder} />;
}
