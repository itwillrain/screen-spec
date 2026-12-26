import { resolveOperation, type OperationScreen } from "./compiled-operation.js";
import { type ConditionResult, type EvaluationInput, type OperationResult } from "./evaluate.js";

import { domainSize, enumerateInputs, readDomain } from "./input-domain.js";

export interface BranchDiagnostic {
  id: string;
  status: "selectable" | "shadowed" | "unreachable" | "inconclusive";
  /** Fallback Branch には通常の条件がないため null。 */
  conditionTrueCount: number | null;
  unknownConditionCount: number;
  unknownConditionExample?: {
    input: EvaluationInput;
    result: Extract<ConditionResult, { kind: "inconclusive" }>;
  };
  selectedCount: number;
  shadowedCount: number;
  selectedExample?: EvaluationInput;
  shadowedExample?: { by: string; input: EvaluationInput };
}

export interface BranchDiagnostics {
  /** 精度の損失を避けるため10進文字列。 */
  totalInputs: string;
  evaluatedInputs: number;
  exhaustive: boolean;
  counts: { selected: number; denied: number; noMatch: number; inconclusive: number };
  noMatchExample?: EvaluationInput;
  deniedExample?: { input: EvaluationInput; result: Extract<OperationResult, { kind: "denied" }> };
  inconclusiveExample?: {
    input: EvaluationInput;
    result: Extract<OperationResult, { kind: "inconclusive" }>;
  };
  branches: BranchDiagnostic[];
}

/** 検証済みの単一 Branched Event を、明示された Input Domain の範囲で診断する。 */
export function diagnoseBranches(
  screen: OperationScreen,
  eventId: string,
  rawDomain: unknown,
): BranchDiagnostics {
  const domain = readDomain(rawDomain);
  const { operation, branches } = resolveOperation(screen, eventId, domain);
  if (!branches.length) throw new Error(`Event "${eventId}" is not a Branched Event`);
  // 選択された条件だけでなく、先行 Branch に隠れた後続条件も独立に調べる。
  const branchIndex = new Map(branches.map((branch, index) => [branch.id, index]));
  const size = domainSize(domain);
  const report: BranchDiagnostics = {
    ...size,
    counts: { selected: 0, denied: 0, noMatch: 0, inconclusive: 0 },
    branches: branches.map((branch) => ({
      id: branch.id,
      status: "inconclusive",
      conditionTrueCount: branch.otherwise === true ? null : 0,
      unknownConditionCount: 0,
      selectedCount: 0,
      shadowedCount: 0,
    })),
  };
  for (const input of enumerateInputs(domain, size.evaluatedInputs)) {
    const { result, conditions } = operation.inspect(input);
    switch (result.kind) {
      case "denied":
        report.counts.denied += 1;
        report.deniedExample ??= { input, result };
        break;
      case "inconclusive":
        report.counts.inconclusive += 1;
        report.inconclusiveExample ??= { input, result };
        break;
      case "no-match":
        report.counts.noMatch += 1;
        report.noMatchExample ??= input;
        break;
      case "selected":
        report.counts.selected += 1;
        break;
    }
    const selected =
      result.kind === "selected" && result.branch !== undefined ? branchIndex.get(result.branch) : undefined;
    if (conditions) {
      for (let j = 0; j < report.branches.length; j += 1) {
        const branch = report.branches[j];
        if (j === selected) {
          branch.selectedCount += 1;
          branch.selectedExample ??= input;
        }
        const evaluation = conditions[j];
        if (!evaluation) continue;
        if (evaluation.kind === "inconclusive") {
          branch.unknownConditionCount += 1;
          branch.unknownConditionExample ??= { input, result: evaluation };
        } else if (evaluation.value) {
          branch.conditionTrueCount = (branch.conditionTrueCount ?? 0) + 1;
          if (selected !== undefined && selected < j) {
            branch.shadowedCount += 1;
            branch.shadowedExample ??= { by: report.branches[selected].id, input };
          }
        }
      }
    }
  }
  const hasAvailableInput = report.counts.selected + report.counts.noMatch > 0;
  for (const branch of report.branches) {
    if (branch.selectedCount > 0) branch.status = "selectable";
    else if (
      report.exhaustive &&
      hasAvailableInput &&
      report.counts.inconclusive === 0 &&
      branch.unknownConditionCount === 0
    ) {
      branch.status = branch.shadowedCount > 0 ? "shadowed" : "unreachable";
    }
  }
  return report;
}
