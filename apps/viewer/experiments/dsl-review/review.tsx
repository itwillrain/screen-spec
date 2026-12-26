import "./review.css";
import { createRoot } from "react-dom/client";
import "../../src/themes.css";
import { Scale } from "./scale";
import { DslReview } from "./dsl-review";
createRoot(document.getElementById("root")!).render(
  import.meta.env.MODE === "scale" ? <Scale /> : <DslReview />,
);
