import { diagnosticTarget } from "./overview-model";
import type { ScreenView } from "./screen-view";

interface Props {
  screen: ScreenView;
  onField: (key: string) => void;
  onApi: (key: string) => void;
  onEvent: (key: string) => void;
  onSource: () => void;
}
export function DiagnosticList({ screen, onField, onApi, onEvent, onSource }: Props) {
  return screen.diagnostics.map((d, index) => {
    const target = diagnosticTarget(screen, d.path);
    function open() {
      switch (target.kind) {
        case "field":
          return onField(target.key);
        case "api":
          return onApi(target.key);
        case "event":
          return onEvent(target.key);
        case "source":
          return onSource();
      }
    }
    return (
      <p key={index} className="overview-notices">
        <strong>{d.severity === "error" ? "エラー" : "警告"}</strong> {d.message}{" "}
        <button className="link" id={"diagnostic-" + screen.id + "-" + index} onClick={open}>
          {target.kind === "source" ? "原文" : "定義"}へ <code>{d.path}</code>
        </button>
      </p>
    );
  });
}
