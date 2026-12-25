type Role = "input" | "draft" | "applied" | "effective";
type Scalars = { string: string; number: number; boolean: boolean };
type Scalar = Scalars[keyof Scalars] | null;

export type ScreenValue<R extends Role, T extends Scalar> =
  | { readonly role: R; readonly present: false }
  | { readonly role: R; readonly present: true; readonly value: T };

export interface ValueSource {
  readonly role: Role;
  readonly fields: Readonly<Record<string, unknown>>;
}

export interface ValueContract {
  readonly role: Role;
  readonly type: keyof Scalars;
  readonly optional?: boolean;
  readonly nullable?: boolean;
}

type Checked<C extends ValueContract> = ScreenValue<
  C["role"],
  Scalars[C["type"]] | ("nullable" extends keyof C ? (true extends C["nullable"] ? null : never) : never)
>;

type Failure = {
  ok: false;
  at: readonly [Role, string];
  reason: "role-mismatch" | "missing" | "null-not-allowed" | "type-mismatch";
  expected: Role | keyof Scalars;
};

/** 受け渡しの境界で一度検査する。補正・既定値の解決は呼び出し側が明示する。 */
export function checkValue<const C extends ValueContract>(
  source: ValueSource,
  key: string,
  contract: C,
): { ok: true; value: Checked<C> } | Failure;
export function checkValue(
  source: ValueSource,
  key: string,
  contract: ValueContract,
): { ok: true; value: ScreenValue<Role, Scalar> } | Failure {
  const { role, fields } = source;
  const expected = contract.type;
  if (role !== contract.role) {
    return { ok: false, at: [role, key], reason: "role-mismatch", expected: contract.role };
  }
  if (!Object.hasOwn(fields, key)) {
    return contract.optional
      ? { ok: true, value: { role, present: false } }
      : { ok: false, at: [role, key], reason: "missing", expected };
  }
  const value = fields[key];
  if (value === null) {
    if (!contract.nullable) return { ok: false, at: [role, key], reason: "null-not-allowed", expected };
  } else if (typeof value !== expected || (typeof value === "number" && !Number.isFinite(value))) {
    return { ok: false, at: [role, key], reason: "type-mismatch", expected };
  }
  return { ok: true, value: { role, present: true, value: value as Scalar } };
}
