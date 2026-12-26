import { resolveOperation, type OperationScreen } from "./compiled-operation.js";
import { type AvailabilityResult, type EvaluationInput, type OperationResult } from "./evaluate.js";
import { domainSize, enumerateInputs, readDomain } from "./input-domain.js";

export interface OperationCounterexample {
  /** 解決済み画面の Event または viewer-v1 のボタンの JSON Pointer。 */
  location: string;
  eventId: string;
  target?: string;
  input: EvaluationInput;
  expected: "denied";
  actual: "allowed";
  result: OperationResult;
}

export interface InvariantVerification {
  status: "verified" | "counterexample" | "inconclusive";
  totalInputs: string;
  evaluatedInputs: number;
  exhaustive: boolean;
  counts: { denied: number; allowed: number; inconclusive: number };
  counterexample?: OperationCounterexample;
  inconclusiveExample?: {
    input: EvaluationInput;
    result: Extract<AvailabilityResult, { kind: "inconclusive" }>;
  };
}

/** 明示された観測状態で、指定した Event の操作を開始できないという不変条件を検証する。 */
export function verifyOperationUnavailable(
  screen: OperationScreen,
  eventId: string,
  rawDomain: unknown,
): InvariantVerification {
  const domain = readDomain(rawDomain);
  if (!("format" in screen) && (!screen.events || !Object.hasOwn(screen.events, eventId)))
    throw new Error(`Unknown Event "${eventId}"`);
  if ("states" in screen && screen.states && !Object.hasOwn(screen.states, domain.state))
    throw new Error(`Unknown state "${domain.state}"`);
  const { operation, location } = resolveOperation(screen, eventId, domain);
  const size = domainSize(domain);
  const report: InvariantVerification = {
    ...size,
    status: "inconclusive",
    counts: { denied: 0, allowed: 0, inconclusive: 0 },
  };
  for (const input of enumerateInputs(domain, size.evaluatedInputs)) {
    const availability = operation.checkAvailability(input);
    report.counts[availability.kind] += 1;
    if (availability.kind === "allowed") {
      // 反例の代表入力だけ Branch も評価する。No Match は操作不可ではない。
      report.counterexample ??= {
        location,
        eventId,
        target: domain.target,
        input,
        expected: "denied",
        actual: "allowed",
        result: operation.evaluate(input),
      };
    } else if (availability.kind === "inconclusive") {
      report.inconclusiveExample ??= { input, result: availability };
    }
  }
  if (report.counterexample) report.status = "counterexample";
  else if (report.exhaustive && report.counts.inconclusive === 0) report.status = "verified";
  return report;
}
