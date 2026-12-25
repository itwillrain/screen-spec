import type { EvaluationInput, EvaluationScreen } from "./evaluate.js";
import {
  prepareTransition,
  type TransitionMessage,
  type TransitionResult,
  type TransitionRule,
} from "./transition.js";

export interface TransitionCase {
  eventId: string;
  targetId?: string;
  rule: TransitionRule;
  message: TransitionMessage;
}

interface Attempt {
  caseIndex: number;
  eventId: string;
  targetId?: string;
  message: TransitionMessage;
  before: EvaluationInput;
}

export interface SequenceStep extends Attempt {
  result: Extract<TransitionResult, { kind: "transition" }>;
}

export interface SequenceReport {
  status: "verified" | "counterexample" | "inconclusive";
  stop: "complete" | "depth-limit" | "evaluation-limit" | "counterexample";
  exhaustive: boolean;
  depth: number;
  visited: number;
  evaluated: number;
  unknown: number;
  counterexample?: SequenceStep[];
  firstUnknown?: Attempt & {
    result: Extract<TransitionResult, { kind: "inconclusive" | "invalid-message" | "invalid-value" }>;
  };
}

interface Node {
  input: EvaluationInput;
  depth: number;
  parent?: Node;
  via?: SequenceStep;
}

function key(input: EvaluationInput): string {
  const entries = Object.keys(input.fields)
    .sort()
    .map((name) => {
      const v = input.fields[name];
      if (v !== null && typeof v !== "string" && typeof v !== "boolean" && !Number.isFinite(v)) {
        throw new TypeError("Expected scalar field: " + name);
      }
      return [name, v, Object.is(v, -0)];
    });
  return JSON.stringify([input.state, input.actor, input.externalAvailability, entries]);
}

function limit(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 100_000) throw new RangeError("Expected integer in 1..100000");
  return n;
}

/** 固定した操作候補を幅優先で探索する。違反判定は直前の観測入力と当該操作だけに依存すること。 */
export function prepareSequenceSearch(screen: EvaluationScreen, cases: readonly TransitionCase[]) {
  if (!cases.length) throw new RangeError("Expected at least one transition case");
  const actions = cases.map(({ eventId, targetId, message, rule }, caseIndex) => ({
    eventId,
    targetId,
    caseIndex,
    message,
    run: prepareTransition(screen, eventId, rule, targetId),
  }));

  return (
    initial: EvaluationInput,
    violates: (step: SequenceStep) => boolean,
    options: { maxDepth?: number; maxEvaluations?: number } = {},
  ): SequenceReport => {
    const maxDepth = limit(options.maxDepth ?? 32);
    const maxEvaluations = limit(options.maxEvaluations ?? 10_000);
    const seen = new Set([key(initial)]);
    const queue: Node[] = [{ input: initial, depth: 0 }];
    const report: SequenceReport = {
      status: "inconclusive",
      stop: "complete",
      exhaustive: false,
      depth: 0,
      visited: 1,
      evaluated: 0,
      unknown: 0,
    };
    for (const node of queue) {
      if (node.depth >= maxDepth) return { ...report, stop: "depth-limit" };
      for (const { eventId, targetId, caseIndex, message, run } of actions) {
        if (report.evaluated >= maxEvaluations) return { ...report, stop: "evaluation-limit" };
        report.evaluated++;
        const before = node.input;
        const result = run(before, message);
        if (result.kind === "denied" || result.kind === "no-match") continue;
        if (result.kind !== "transition") {
          report.unknown++;
          report.firstUnknown ??= { before, eventId, targetId, caseIndex, message, result };
          continue;
        }
        const step = { before, eventId, targetId, caseIndex, message, result };
        report.depth = node.depth + 1;
        // 同じ観測点に戻る操作自体が違反する場合も検査する。
        if (violates(step)) {
          const path: SequenceStep[] = [step];
          let cur: Node | undefined = node;
          while (cur?.via) {
            path.push(cur.via);
            cur = cur.parent;
          }
          return {
            ...report,
            status: "counterexample",
            stop: "counterexample",
            counterexample: path.reverse(),
          };
        }
        const id = key(result.next);
        if (seen.has(id)) continue;
        seen.add(id);
        report.visited++;
        queue.push({ input: result.next, depth: report.depth, parent: node, via: step });
      }
    }
    report.exhaustive = report.unknown === 0;
    if (report.exhaustive) report.status = "verified";
    return report;
  };
}
