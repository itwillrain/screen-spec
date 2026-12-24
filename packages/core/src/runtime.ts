import { prepareOperation, type EvaluationInput, type EvaluationScreen } from "./evaluate.js";

export type { EvaluationInput, EvaluationScreen } from "./evaluate.js";

export interface ScreenRuntime {
  available(id: string, input: EvaluationInput): import("./evaluate.js").AvailabilityResult;
  evaluate(id: string, input: EvaluationInput): import("./evaluate.js").OperationResult;
}

/** 対象画面の条件を初期化時に一度だけ準備する。 */
export function createScreenRuntime(screen: EvaluationScreen): ScreenRuntime {
  const operations = new Map(Object.keys(screen.events ?? {}).map(id => [id, prepareOperation(screen, id)]));
  const unknown = { kind: "inconclusive", reason: "unsupported-operation" } as const;
  return {
    available: (id: string, input: EvaluationInput) => operations.get(id)?.checkAvailability(input) ?? unknown,
    evaluate: (id: string, input: EvaluationInput) => operations.get(id)?.evaluate(input) ?? unknown,
  };
}
