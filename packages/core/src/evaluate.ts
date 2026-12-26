import { parseCondition, type ConditionNode, type CondOperand, type ParsedCondition } from "./expr.js";

type InconclusiveReason =
  | "missing-input"
  | "type-mismatch"
  | "unsupported-expression"
  | "invalid-expression"
  | "unsupported-operation"
  | "external-availability";

interface Inconclusive {
  kind: "inconclusive";
  reason: InconclusiveReason;
  reference?: string;
  at?: string;
}

export type ConditionResult = { kind: "known"; value: boolean } | Inconclusive;
type Scalar = string | number | boolean | null;
type OperandResult = { kind: "value"; value: Scalar } | Inconclusive;

function own<T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

function operandValue(operand: CondOperand, fields: Readonly<Record<string, unknown>>): OperandResult {
  if (operand.type === "ref" && (operand.root !== "fields" || operand.path.length !== 1)) {
    return { kind: "inconclusive", reason: "unsupported-expression", reference: operand.raw };
  }
  const value = operand.type === "literal" ? operand.value : own(fields, operand.path[0]);
  if (value === undefined) return { kind: "inconclusive", reason: "missing-input", reference: operand.raw };
  if (typeof value === "number" && !Number.isFinite(value)) {
    return {
      kind: "inconclusive",
      reason: operand.type === "literal" ? "invalid-expression" : "type-mismatch",
      reference: operand.raw,
    };
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return { kind: "value", value };
  }
  return { kind: "inconclusive", reason: "type-mismatch", reference: operand.raw };
}

function supportedOperand(value: CondOperand) {
  return value.type === "literal" || (value.root === "fields" && value.path.length === 1);
}
export function supportsCondition(node: ConditionNode): boolean {
  if (node.type !== "comparison") return node.parts.every(supportsCondition);
  return (
    (node.op === "==" ||
      node.op === "!=" ||
      [node.left, node.right].every((x) => x.type === "ref" || typeof x.value === "number")) &&
    supportedOperand(node.left) &&
    supportedOperand(node.right)
  );
}

/** M7: 評価済みの Field 値とパース済みの式から、暗黙の型変換なしに比較する。 */
export function evaluateCondition(
  condition: ParsedCondition,
  fields: Readonly<Record<string, unknown>>,
): ConditionResult {
  if (condition.errors.length || !condition.ast)
    return { kind: "inconclusive", reason: "invalid-expression" };
  return evaluateNode(condition.ast, fields);
}
function evaluateNode(ast: ConditionNode, fields: Readonly<Record<string, unknown>>): ConditionResult {
  if (ast.type !== "comparison") {
    // A false clause cannot hide an invalid observation from verification.
    let value = ast.type === "and";
    for (const part of ast.parts) {
      const result = evaluateNode(part, fields);
      if (result.kind === "inconclusive") return result;
      value = ast.type === "and" ? value && result.value : value || result.value;
    }
    return { kind: "known", value };
  }

  const left = operandValue(ast.left, fields);
  if (left.kind === "inconclusive") return left;
  const right = operandValue(ast.right, fields);
  if (right.kind === "inconclusive") return right;
  if (typeof left.value !== typeof right.value) return { kind: "inconclusive", reason: "type-mismatch" };
  if (ast.op !== "==" && ast.op !== "!=") {
    const a = left.value,
      b = right.value;
    if (typeof a !== "number" || typeof b !== "number")
      return { kind: "inconclusive", reason: "type-mismatch" };
    switch (ast.op) {
      case ">":
        return { kind: "known", value: a > b };
      case "<":
        return { kind: "known", value: a < b };
      case ">=":
        return { kind: "known", value: a >= b };
      case "<=":
        return { kind: "known", value: a <= b };
      default:
        return { kind: "inconclusive", reason: "unsupported-expression" };
    }
  }
  return { kind: "known", value: ast.op === "==" ? left.value === right.value : left.value !== right.value };
}

// Hoist the common field/literal check out of repeated domain evaluations.
function prepareGuard(source: string) {
  const condition = parseCondition(source);
  const ast = condition.ast;
  if (
    !condition.errors.length &&
    ast?.type === "comparison" &&
    (ast.op === "==" || ast.op === "!=") &&
    supportedOperand(ast.left) &&
    ast.left.type === "ref" &&
    ast.right.type === "literal" &&
    (typeof ast.right.value === "boolean" || typeof ast.right.value === "string")
  ) {
    const key = ast.left.path[0],
      literal = ast.right.value,
      equal = ast.op === "==",
      reference = ast.left.raw;
    return (fields: Readonly<Record<string, unknown>>): ConditionResult => {
      const value = own(fields, key);
      if (value === undefined) return { kind: "inconclusive", reason: "missing-input", reference };
      if (typeof value !== typeof literal) return { kind: "inconclusive", reason: "type-mismatch" };
      return { kind: "known", value: equal ? value === literal : value !== literal };
    };
  }
  return (fields: Readonly<Record<string, unknown>>) => evaluateCondition(condition, fields);
}

interface EvaluationField {
  type: string;
  eventId?: string;
  visibleWhen?: string;
  enabledWhen?: string;
  permission?: unknown;
}

interface EvaluationBranch {
  id: string;
  to: string;
  when?: string;
  otherwise?: boolean;
}

interface EvaluationEvent {
  from: string;
  to?: string;
  target?: string;
  trigger?: string | { component: string; event: string };
  branches?: readonly EvaluationBranch[];
}

interface RoleAccess {
  screen?: { view: boolean };
  fields?: Readonly<Record<string, { view?: boolean; edit?: boolean }>>;
  events?: Readonly<Record<string, { execute?: boolean }>>;
}

/** Resolved Specification のうち、M7 が参照する契約。 */
export interface EvaluationScreen {
  states?: Readonly<Record<string, unknown>>;
  fields?: Readonly<Record<string, EvaluationField>>;
  events?: Readonly<Record<string, EvaluationEvent>>;
  accessControl?: { roles: Readonly<Record<string, RoleAccess>> };
  permissions?: readonly unknown[];
}

/** 評価時点の観測入力。fields は既定値・Binding を解決した後の Effective Field Value。 */
export interface EvaluationInput {
  state: string;
  actor?: string;
  fields: Readonly<Record<string, unknown>>;
  /** 仕様外の業務判定。必要な結果を取得できない場合は明示的に unknown を渡す。 */
  externalAvailability?: boolean | "unknown";
}

export type OperationResult =
  | { kind: "selected"; branch?: string; to: string }
  | { kind: "denied"; reason: "state" | "permission" | "visibility" | "enabled" | "external-availability" }
  | { kind: "no-match" }
  | Inconclusive;

export interface PreparedOperation {
  checkAvailability(input: EvaluationInput): AvailabilityResult;
  evaluate(input: EvaluationInput): OperationResult;
  /** 診断時だけ、操作可の場合に全 Branch の条件を独立に評価する。null は Fallback。 */
  inspect(input: EvaluationInput): {
    result: OperationResult;
    conditions?: ReadonlyArray<ConditionResult | null>;
  };
}

const unsupportedOperation: Inconclusive = { kind: "inconclusive", reason: "unsupported-operation" };
const unsupported: PreparedOperation = {
  checkAvailability: () => unsupportedOperation,
  evaluate: () => unsupportedOperation,
  inspect: () => ({ result: unsupportedOperation }),
};
export type AvailabilityResult =
  | { kind: "allowed" }
  | Inconclusive
  | Extract<OperationResult, { kind: "denied" }>;
const allowed = { kind: "allowed" } as const;

/** 検証済み・参照解決済みの単一画面を対象に、条件式を一度だけパースして繰り返し評価する。 */
export function prepareOperation(
  screen: EvaluationScreen,
  eventId: string,
  targetId?: string,
): PreparedOperation {
  const event = own(screen.events, eventId);
  if (!event || typeof event.trigger === "object" || screen.permissions?.length) {
    return unsupported;
  }
  // 共通 Event の複数の Field のうちどれを操作するかは、呼び出し元が明示する。
  let target = targetId ?? event.target;
  if (target === undefined) {
    for (const key of Object.keys(screen.fields ?? {})) {
      if (own(screen.fields, key)?.eventId !== eventId) continue;
      if (target !== undefined) return unsupported;
      target = key;
    }
  }
  const field = target === undefined ? undefined : own(screen.fields, target);
  if (
    (target !== undefined && !field) ||
    (targetId !== undefined && (event.target ? targetId !== event.target : field?.eventId !== eventId)) ||
    field?.permission !== undefined
  ) {
    return unsupported;
  }
  const visible = field?.visibleWhen === undefined ? undefined : prepareGuard(field.visibleWhen);
  const enabled = field?.enabledWhen === undefined ? undefined : prepareGuard(field.enabledWhen);
  const branches = event.branches?.map((branch) => ({
    id: branch.id,
    to: branch.to,
    condition: branch.otherwise === true ? undefined : parseCondition(branch.when ?? ""),
  }));

  const eventFrom = event.from;
  const trigger = event.trigger;
  const linearTo = event.to;
  function availability(input: EvaluationInput): AvailabilityResult {
    if (input.state !== eventFrom) return { kind: "denied", reason: "state" };
    if (screen.accessControl) {
      if (input.actor === undefined)
        return { kind: "inconclusive", reason: "missing-input", reference: "actor" };
      const role = own(screen.accessControl.roles, input.actor);
      const execute = own(role?.events, eventId)?.execute ?? own(role?.events, "*")?.execute;
      if (role?.screen?.view !== true || execute !== true) return { kind: "denied", reason: "permission" };
      if (target !== undefined) {
        const individual = own(role.fields, target);
        const wildcard = own(role.fields, "*");
        if (
          (individual?.view ?? wildcard?.view) !== true ||
          (trigger === "change" && (individual?.edit ?? wildcard?.edit) !== true)
        ) {
          return { kind: "denied", reason: "permission" };
        }
      }
    }
    if (input.externalAvailability === false) return { kind: "denied", reason: "external-availability" };
    if (visible) {
      const result = visible(input.fields);
      if (result.kind === "inconclusive") return { ...result, at: "visibleWhen" };
      if (!result.value) return { kind: "denied", reason: "visibility" };
    }
    if (enabled) {
      const result = enabled(input.fields);
      if (result.kind === "inconclusive") return { ...result, at: "enabledWhen" };
      if (!result.value) return { kind: "denied", reason: "enabled" };
    }
    if (input.externalAvailability === "unknown")
      return { kind: "inconclusive", reason: "external-availability" };
    return allowed;
  }

  function select(
    input: EvaluationInput,
    inspected?: ReadonlyArray<ConditionResult | null>,
  ): OperationResult {
    if (branches) {
      for (let index = 0; index < branches.length; index += 1) {
        const branch = branches[index];
        if (branch.condition) {
          const result = inspected?.[index] ?? evaluateCondition(branch.condition, input.fields);
          if (result.kind === "inconclusive") return { ...result, at: branch.id };
          if (!result.value) continue;
        }
        return { kind: "selected", branch: branch.id, to: branch.to };
      }
      return { kind: "no-match" };
    }
    return linearTo === undefined ? unsupportedOperation : { kind: "selected", to: linearTo };
  }

  return {
    checkAvailability: availability,
    evaluate(input) {
      const availabilityResult = availability(input);
      return availabilityResult.kind === "allowed" ? select(input) : availabilityResult;
    },
    inspect(input) {
      const availabilityResult = availability(input);
      if (availabilityResult.kind !== "allowed") return { result: availabilityResult };
      const conditions = branches?.map((branch) =>
        branch.condition ? evaluateCondition(branch.condition, input.fields) : null,
      );
      return { result: select(input, conditions), conditions };
    },
  };
}
