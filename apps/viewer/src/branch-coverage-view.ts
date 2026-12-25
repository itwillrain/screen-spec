import { calculateBranchCoverage, type EvaluationScreen } from "@screen-spec/core";
import type { ScreenView } from "./screen-view";

/** CLIと同じcore結果を返す。Viewer ViewModelから期待値を作らない。 */
export function calculateScreenCoverage(
  screen: Pick<ScreenView, "id" | "valid" | "resolvedScreen" | "projectTestData">,
  eventId: string,
  config: unknown,
) {
  if (!screen.valid) throw new Error("有効な画面仕様が必要です");
  const testData = screen.projectTestData
    .map((document) => document.testData)
    .filter(
      (data) =>
        typeof data === "object" &&
        data !== null &&
        Object.hasOwn(data, "screen") &&
        (data as { screen: unknown }).screen === screen.id,
    );
  return calculateBranchCoverage(
    screen.resolvedScreen as EvaluationScreen & { id: string },
    eventId,
    config,
    testData,
  );
}
