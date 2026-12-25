import {
  prepareOperation,
  type EvaluationInput,
  type EvaluationScreen,
  type OperationResult,
} from "./evaluate.js";
import { checkValue, type ValueContract } from "./screen-value.js";

type Scalar = string | number | boolean | null;
type Shape = Readonly<Record<string, ValueContract["type"]>>;

export interface TransitionMessage {
  readonly kind: "input" | "outcome";
  readonly fields: Readonly<Record<string, unknown>>;
}

export interface TransitionRule {
  readonly kind: TransitionMessage["kind"];
  readonly set?: Readonly<Record<string, Scalar>>;
  readonly copy?: Shape;
  readonly request?: { readonly name: string; readonly arguments: Shape };
}

export interface EffectRequest {
  readonly name: string;
  readonly arguments: Readonly<Record<string, Scalar>>;
}

type InvalidValue = {
  kind: "invalid-value";
  at: readonly [string, string];
  reason: string;
  expected: string;
};
export type TransitionResult =
  | Exclude<OperationResult, { kind: "selected" }>
  | { kind: "invalid-message"; expected: TransitionMessage["kind"] }
  | InvalidValue
  | { kind: "transition"; next: EvaluationInput; branch?: string; requests: readonly EffectRequest[] };

function bindings(shape: Shape = {}) {
  return Object.entries(shape).map(([key, type]) => ({ key, contract: { role: "input", type } as const }));
}

function project(
  message: TransitionMessage,
  entries: ReturnType<typeof bindings>,
): { kind: "values"; fields: Record<string, Scalar> } | InvalidValue {
  const source = { role: "input", fields: message.fields } as const;
  const fields: Record<string, Scalar> = Object.create(null);
  for (const { key, contract } of entries) {
    const result = checkValue(source, key, contract);
    if (!result.ok) {
      const { at, reason, expected } = result;
      return { kind: "invalid-value", at, reason, expected };
    }
    if (result.value.present) fields[key] = result.value.value;
  }
  return { kind: "values", fields };
}

/** 検証・参照解決済みの画面と固定の規則から、I/O を行わない1操作を準備する。 */
export function prepareTransition(
  screen: EvaluationScreen,
  eventId: string,
  rule: TransitionRule,
  targetId?: string,
) {
  const operation = prepareOperation(screen, eventId, targetId);
  const copy = bindings(rule.copy);
  const args = bindings(rule.request?.arguments);
  const set = { ...rule.set };
  const kind = rule.kind;
  const request = rule.request?.name;
  for (const { key } of copy) {
    if (Object.hasOwn(set, key)) throw new Error("Duplicate transition assignment: " + key);
  }
  for (const [key, value] of Object.entries(set)) {
    if (typeof value === "number" && !Number.isFinite(value))
      throw new Error("Non-finite assignment: " + key);
  }

  return (current: EvaluationInput, message: TransitionMessage): TransitionResult => {
    if (message.kind !== kind) return { kind: "invalid-message", expected: kind };
    const selected = operation.evaluate(current);
    if (selected.kind !== "selected") return selected;

    const values = project(message, copy);
    if (values.kind === "invalid-value") return values;
    const requests: EffectRequest[] = [];
    if (request !== undefined) {
      const payload = project(message, args);
      if (payload.kind === "invalid-value") return payload;
      requests.push({ name: request, arguments: { ...payload.fields } });
    }
    const fields = { ...current.fields, ...set, ...values.fields };
    return {
      kind: "transition",
      next: { ...current, state: selected.to, fields },
      branch: selected.branch,
      requests,
    };
  };
}
