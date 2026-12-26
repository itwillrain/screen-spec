import { load, useScreen, type Project } from "./project";
import { useEffect, useState } from "react";
import type { CompositionIr } from "@screen-spec/core/runtime";
import type { Revision } from "./compare";
import { Integrated } from "./integrated";
import { SourceDialog, useReviewLocation } from "./navigation";

type Item = { id: string; title: string; kind: "csv" | "weekly" };
type Screen = Item & Revision<CompositionIr> & { ir: CompositionIr };
function Selected({ screen }: { screen: Screen }) {
  const { kind } = screen;
  const { locate, close } = useReviewLocation([kind], kind);
  const { line } = locate(screen);
  return (
    <section data-screen={screen.id}>
      <h2>{screen.title}</h2>
      <Integrated name={kind} ir={screen.ir} example={screen} />
      {line !== undefined && <SourceDialog example={screen} line={line} close={close} />}
    </section>
  );
}

function ProjectReview({ project, folder }: { project: Project<Screen>; folder: string }) {
  const [query, setQuery] = useState("");
  const [id, setId] = useState(project.items[0].id);
  const { screen, failed } = useScreen(project, folder, id);
  const matches = project.items.filter((item) => item.id.includes(query) || item.title.includes(query));
  if (failed) return <p role="alert">読込失敗</p>;
  return (
    <main className="dsl-review">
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
  const [project, setProject] = useState<Project<Screen>>();
  useEffect(() => {
    void load<Project<Screen>>(folder + file).then(setProject);
  }, [folder, file]);
  return project && <ProjectReview project={project} folder={folder} />;
}
