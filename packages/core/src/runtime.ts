import { parseCondition } from "./expr.js";
import {
  evaluateCondition,
  type ConditionResult,
  prepareOperation,
  type EvaluationInput,
  type EvaluationScreen,
} from "./evaluate.js";

export type { EvaluationInput, EvaluationScreen } from "./evaluate.js";

export interface ScreenRuntime {
  /** visibleWhen の式のみ。権限や操作可否は含めない。 */
  visibleWhen(field: string, input: EvaluationInput): ConditionResult;
  available(id: string, input: EvaluationInput): import("./evaluate.js").AvailabilityResult;
  evaluate(id: string, input: EvaluationInput): import("./evaluate.js").OperationResult;
}

/** 対象画面の条件を初期化時に一度だけ準備する。 */
export function createScreenRuntime(screen: EvaluationScreen): ScreenRuntime {
  const operations = new Map(
    Object.keys(screen.events ?? {}).map((id) => [id, prepareOperation(screen, id)]),
  );
  const conditions = new Map<string, ReturnType<typeof parseCondition>>();
  const unknown = { kind: "inconclusive", reason: "unsupported-operation" } as const;
  return {
    visibleWhen(field, input) {
      if (!screen.fields || !Object.hasOwn(screen.fields, field)) return unknown;
      const expression = screen.fields[field].visibleWhen;
      if (expression === undefined) return { kind: "known", value: true };
      let condition = conditions.get(expression);
      if (!condition) {
        condition = parseCondition(expression);
        conditions.set(expression, condition);
      }
      return evaluateCondition(condition, input.fields);
    },
    available: (id: string, input: EvaluationInput) =>
      operations.get(id)?.checkAvailability(input) ?? unknown,
    evaluate: (id: string, input: EvaluationInput) => operations.get(id)?.evaluate(input) ?? unknown,
  };
}

export { prepareTransition } from "./transition.js";

/** @experimental Rustで生成した画面IRの操作検証用。 */
export { createIrRuntime, type ScreenIr } from "./ir-runtime.js";
export { createCompiledRuntime } from "./compiled-runtime.js";
export type { FlowIr } from "./flow-runtime.js";
export type { CompositionIr } from "./composition-runtime.js";
export { toViewerIr, type ViewerIr, type ViewerItem } from "./viewer-ir.js";
export { replayScreen } from "./screen-replay.js";
export { prepareButtonObservation } from "./compiled-operation.js";
