import { createRoot } from "react-dom/client";
import { App } from "../src/App";
import { ViewerDesign, createDesignRegistry, type InspectorProps } from "../src/viewer-design";
import "../src/styles.css";

function Compact({ definition, evidence, condition, constraints, apis }: InspectorProps) {
  return (
    <div data-testid="compact-inspector">
      <h3>簡易表示 · {definition}</h3>
      <code>{condition}</code>
      <p>{constraints.join(" / ")}</p>
      <p>{apis.join(" / ")}</p>
      {evidence}
    </div>
  );
}
const resolve = createDesignRegistry({ compact: { Inspector: Compact } });
createRoot(document.getElementById("root")!).render(
  <ViewerDesign value={resolve("compact")}>
    <App />
  </ViewerDesign>,
);
