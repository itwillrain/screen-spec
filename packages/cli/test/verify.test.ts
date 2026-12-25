import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const fixture = (name: string) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));
const userEdit = fileURLToPath(new URL("../../../examples/pages/users/edit.screen.yaml", import.meta.url));

it("ユーザー編集の送信中の不変条件をCLIで確認する", () => {
  const result = spawnSync(
    process.execPath,
    [cli, "verify", userEdit, "submit", fixture("submission.domain.json")],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    status: "verified",
    exhaustive: true,
    counts: { denied: 3, allowed: 0, inconclusive: 0 },
  });
});

it("反例のJSONを出力し、確認済みと終了コードを区別する", () => {
  const result = spawnSync(
    process.execPath,
    [cli, "verify", fixture("overlap.screen.yaml"), "edit", fixture("overlap.domain.json")],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(3);
  expect(JSON.parse(result.stdout)).toMatchObject({
    status: "counterexample",
    counterexample: {
      eventId: "edit",
      location: "/screen/events/edit",
      expected: "denied",
      actual: "allowed",
      input: { state: "viewing", fields: { role: "admin" } },
      result: { kind: "selected", branch: "editable", to: "editing" },
    },
  });
});

it("存在しないEvent、未指定の引数は入力エラー", () => {
  const result = spawnSync(
    process.execPath,
    [cli, "verify", userEdit, "missing", fixture("submission.domain.json")],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  const usage = spawnSync(process.execPath, [cli, "verify", userEdit], { encoding: "utf8" });
  expect(usage.status).toBe(2);
});

it("探索上限による判定不能を成功と区別する", () => {
  const result = spawnSync(
    process.execPath,
    [cli, "verify", userEdit, "submit", fixture("submission-limited.domain.json")],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(4);
  expect(JSON.parse(result.stdout)).toMatchObject({
    status: "inconclusive",
    exhaustive: false,
    evaluatedInputs: 1,
    totalInputs: "3",
  });
});
