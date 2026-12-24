import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { prepareOperation, type EvaluationScreen } from "../src/evaluate.js";
import { resolveDocument } from "../src/node.js";

const example = fileURLToPath(new URL("../../../examples/pages/users/edit.screen.yaml", import.meta.url));
type SubmitEvent = NonNullable<EvaluationScreen["events"]>[string] & {
  action?: { apiCall?: string };
  onSuccess?: { to?: string };
  onError?: { to?: string; cases?: { to: string }[] };
  expects?: { state?: string };
};

async function userEdit(): Promise<EvaluationScreen & { events: { submit: SubmitEvent } }> {
  return (await resolveDocument(example) as { screen: EvaluationScreen & { events: { submit: SubmitEvent } } }).screen;
}

describe("M9 二重送信の観測点（評価器の基礎契約）", () => {
  it("送信直後は再送信不可、入力エラー後の編集状態では再送信可能", async () => {
    const screen = await userEdit();
    const submit = prepareOperation(screen, "submit");
    const input = { actor: "admin", fields: {}, state: "editing" };
    const first = submit.evaluate(input);
    expect(first).toEqual({ kind: "selected", to: "submitting" });
    if (first.kind !== "selected") throw new Error("submit was not selected");

    // 実行後の観測は Event の遷移先を使い、expects を観測結果にしない。
    expect(submit.evaluate({ ...input, state: first.to })).toEqual({ kind: "denied", reason: "state" });
    expect(screen.events.submit.action?.apiCall).toBe("updateUser");

    // API 結果に応じた遷移の契約。API の成否自体はここでは実行しない。
    const successState = screen.events.submit.onSuccess?.to;
    const errorState = screen.events.submit.onError?.to;
    const validationErrorState = screen.events.submit.onError?.cases?.[0]?.to;
    expect([successState, errorState, validationErrorState]).toEqual(["viewing", "error", "editing"]);
    expect(submit.evaluate({ ...input, state: successState! })).toMatchObject({ kind: "denied" });
    expect(submit.evaluate({ ...input, state: errorState! })).toMatchObject({ kind: "denied" });
    expect(submit.evaluate({ ...input, state: validationErrorState! })).toMatchObject({ kind: "selected", to: "submitting" });
  });

  it("送信中を直接観測することで、再送信を許す誤った契約の反例候補を再現する", async () => {
    const screen = await userEdit();
    const broken = { ...screen, events: { ...screen.events, submit: { ...screen.events.submit, from: "submitting" } } };
    const input = { actor: "admin", fields: {}, state: "submitting" };
    expect(prepareOperation(broken, "submit").evaluate(input)).toMatchObject({ kind: "selected", to: "submitting" });
    expect(prepareOperation(screen, "submit").evaluate(input)).toEqual({ kind: "denied", reason: "state" });
  });

  it("操作可否の判定不能を操作不可とみなさない", async () => {
    const screen = await userEdit();
    const broken = { ...screen, events: { ...screen.events, submit: { ...screen.events.submit, from: "submitting" } } };
    expect(prepareOperation(broken, "submit").evaluate({ state: "submitting", fields: {} }))
      .toMatchObject({ kind: "inconclusive", reason: "missing-input", reference: "actor" });
  });
});
