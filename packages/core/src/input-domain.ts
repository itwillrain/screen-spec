import type { EvaluationInput } from "./evaluate.js";

type Scalar = string | number | boolean | null;
const DEFAULT_MAX_INPUTS = 10_000;
const MAX_INPUTS = 100_000;

export interface InputDomain {
  state: string;
  actor?: string;
  target?: string;
  externalAvailability?: boolean | "unknown";
  fields: ReadonlyArray<readonly [string, readonly Scalar[]]>;
  maxInputs: number;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isScalar(value: unknown): value is Scalar {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/** 明示された有限の直積のみ。Fixture や Field の default から候補を推定しない。 */
export function readDomain(raw: unknown): InputDomain {
  const keys = new Set(["state", "actor", "target", "externalAvailability", "fields", "maxInputs"]);
  if (!isRecord(raw) || Object.keys(raw).some((key) => !keys.has(key)))
    throw new Error("Invalid Input Domain");
  const { state, actor, target, externalAvailability, fields, maxInputs = DEFAULT_MAX_INPUTS } = raw;
  if (
    typeof state !== "string" ||
    !state ||
    (actor !== undefined && (typeof actor !== "string" || !actor)) ||
    (target !== undefined && (typeof target !== "string" || !target)) ||
    (externalAvailability !== undefined &&
      typeof externalAvailability !== "boolean" &&
      externalAvailability !== "unknown") ||
    !isRecord(fields) ||
    typeof maxInputs !== "number" ||
    !Number.isSafeInteger(maxInputs) ||
    maxInputs < 1 ||
    maxInputs > MAX_INPUTS
  ) {
    throw new Error("Invalid Input Domain state, actor, target, fields or maxInputs");
  }
  const values: Array<readonly [string, readonly Scalar[]]> = [];
  for (const [key, candidates] of Object.entries(fields)) {
    if (
      !key ||
      !Array.isArray(candidates) ||
      !candidates.length ||
      !Array.from(candidates).every(isScalar) ||
      new Set(candidates).size !== candidates.length
    ) {
      throw new Error(`Invalid or duplicate candidates in fields.${key}`);
    }
    values.push([key, candidates as Scalar[]]);
  }
  return { state, actor, target, externalAvailability, fields: values, maxInputs };
}

/** 直積の総件数と列挙上限。数値の精度を失わない。 */
export function domainSize(domain: InputDomain): {
  totalInputs: string;
  evaluatedInputs: number;
  exhaustive: boolean;
} {
  const total = domain.fields.reduce((product, [, candidates]) => product * BigInt(candidates.length), 1n);
  const count = Number(total < BigInt(domain.maxInputs) ? total : BigInt(domain.maxInputs));
  return { totalInputs: total.toString(), evaluatedInputs: count, exhaustive: BigInt(count) === total };
}

/** 直積を配列化せず、上限まで決定的な順序で列挙する。 */
export function* enumerateInputs(domain: InputDomain, count: number): IterableIterator<EvaluationInput> {
  const indices = domain.fields.map(() => 0);
  for (let i = 0; i < count; i += 1) {
    yield {
      state: domain.state,
      actor: domain.actor,
      externalAvailability: domain.externalAvailability,
      fields: Object.fromEntries(
        domain.fields.map(([name, candidates], index) => [name, candidates[indices[index]]]),
      ),
    };
    for (let j = indices.length - 1; j >= 0; j -= 1) {
      indices[j] += 1;
      if (indices[j] < domain.fields[j][1].length) break;
      indices[j] = 0;
    }
  }
}
