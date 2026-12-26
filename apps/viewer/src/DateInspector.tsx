import { ViewerDesign } from "./viewer-design";
import { useContext } from "react";
import { relatedApis } from "./connections";
import type { FieldView, ScreenView } from "./screen-view";
import InputEvidence from "./InputEvidence";

export default function DateInspector({ screen, field }: { screen: ScreenView; field: FieldView }) {
  const optional = !field.required && !field.validations.some((v) => v.rule === "required");
  const apis = relatedApis(screen, "fields", field.key);
  const { Inspector } = useContext(ViewerDesign);
  return (
    <Inspector
      definition={optional ? "任意" : "必須"}
      evidence={<InputEvidence id={screen.id} field={field.key} optional={optional} />}
      condition={field.visibleWhen}
      constraints={field.validations.map((v) =>
        [v.rule, v.value, v.message].filter((x) => x !== undefined).join(" "),
      )}
      apis={apis.map((a) => a.direction + " " + a.name)}
    />
  );
}
