import { prepareOperation, type ConditionResult, type EvaluationInput, type EvaluationScreen, type OperationResult } from "./evaluate.js";

type Scalar = string | number | boolean | null;
const DEFAULT_MAX_INPUTS = 10_000;
const MAX_INPUTS = 100_000;

interface InputDomain {
  state: string;
  actor?: string;
  target?: string;
  externalAvailability?: boolean | "unknown";
  fields: ReadonlyArray<readonly [string, readonly Scalar[]]>;
  maxInputs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScalar(value: unknown): value is Scalar {
  return value === null || typeof value === "string" || typeof value === "boolean"
    || (typeof value === "number" && Number.isFinite(value));
}

/** 明示された有限の直積のみ。Fixture や Field の default から候補を推定しない。 */
function readDomain(raw: unknown): InputDomain {
  const keys = new Set(["state", "actor", "target", "externalAvailability", "fields", "maxInputs"]);
  if (!isRecord(raw) || Object.keys(raw).some((key) => !keys.has(key))) throw new Error("Invalid Input Domain");
  const { state, actor, target, externalAvailability, fields, maxInputs = DEFAULT_MAX_INPUTS } = raw;
  if (typeof state !== "string" || !state
    || (actor !== undefined && (typeof actor !== "string" || !actor))
    || (target !== undefined && (typeof target !== "string" || !target))
    || (externalAvailability !== undefined && typeof externalAvailability !== "boolean" && externalAvailability !== "unknown")
    || !isRecord(fields)
    || typeof maxInputs !== "number" || !Number.isSafeInteger(maxInputs) || maxInputs < 1 || maxInputs > MAX_INPUTS) {
    throw new Error("Invalid Input Domain state, actor, target, fields or maxInputs");
  }
  const values: Array<readonly [string, readonly Scalar[]]> = [];
  for (const [key, candidates] of Object.entries(fields)) {
    if (!key || !Array.isArray(candidates) || !candidates.length
      || !Array.from(candidates).every(isScalar) || new Set(candidates).size !== candidates.length) {
      throw new Error(`Invalid or duplicate candidates in fields.${key}`);
    }
    values.push([key, candidates as Scalar[]]);
  }
  return { state, actor, target, externalAvailability, fields: values, maxInputs };
}

export interface BranchDiagnostic {
  id: string;
  status: "selectable" | "shadowed" | "unreachable" | "inconclusive";
  /** Fallback Branch には通常の条件がないため null。 */
  conditionTrueCount: number | null;
  unknownConditionCount: number;
  unknownConditionExample?: { input: EvaluationInput; result: Extract<ConditionResult, { kind: "inconclusive" }> };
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
  inconclusiveExample?: { input: EvaluationInput; result: Extract<OperationResult, { kind: "inconclusive" }> };
  branches: BranchDiagnostic[];
}

/** 検証済みの単一 Branched Event を、明示された Input Domain の範囲で診断する。 */
export function diagnoseBranches(screen: EvaluationScreen, eventId: string, rawDomain: unknown): BranchDiagnostics {
  const domain = readDomain(rawDomain);
  const event = screen.events && Object.hasOwn(screen.events, eventId) ? screen.events[eventId] : undefined;
  if (!event?.branches?.length) throw new Error(`Event "${eventId}" is not a Branched Event`);
  const operation = prepareOperation(screen, eventId, domain.target);
  // 選択された条件だけでなく、先行 Branch に隠れた後続条件も独立に調べる。
  const branchIndex = new Map(event.branches.map((branch, index) => [branch.id, index]));
  const total = domain.fields.reduce((product, [, candidates]) => product * BigInt(candidates.length), 1n);
  const count = Number(total < BigInt(domain.maxInputs) ? total : BigInt(domain.maxInputs));
  const report: BranchDiagnostics = {
    totalInputs: total.toString(),
    evaluatedInputs: count,
    exhaustive: BigInt(count) === total,
    counts: { selected: 0, denied: 0, noMatch: 0, inconclusive: 0 },
    branches: event.branches.map((branch) => ({
      id: branch.id,
      status: "inconclusive",
      conditionTrueCount: branch.otherwise === true ? null : 0,
      unknownConditionCount: 0,
      selectedCount: 0,
      shadowedCount: 0,
    })),
  };
  // 直積全体をメモリに構築しない。最後の Field を最速で変化させる決定的な順序。
  const indices = domain.fields.map(() => 0);
  for (let i = 0; i < count; i += 1) {
    const input: EvaluationInput = {
      state: domain.state,
      actor: domain.actor,
      externalAvailability: domain.externalAvailability,
      fields: Object.fromEntries(domain.fields.map(([name, candidates], index) => [name, candidates[indices[index]]])),
    };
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
    const selected = result.kind === "selected" && result.branch !== undefined ? branchIndex.get(result.branch) : undefined;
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
    for (let j = indices.length - 1; j >= 0; j -= 1) {
      indices[j] += 1;
      if (indices[j] < domain.fields[j][1].length) break;
      indices[j] = 0;
    }
  }
  const hasAvailableInput = report.counts.selected + report.counts.noMatch > 0;
  for (const branch of report.branches) {
    if (branch.selectedCount > 0) branch.status = "selectable";
    else if (report.exhaustive && hasAvailableInput && report.counts.inconclusive === 0 && branch.unknownConditionCount === 0) {
      branch.status = branch.shadowedCount > 0 ? "shadowed" : "unreachable";
    }
  }
  return report;
}
