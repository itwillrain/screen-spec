import assert from "node:assert/strict";
import { test } from "node:test";
import { performance } from "node:perf_hooks";
import { proposal, resolveUses, submit, compareUses, checkContract } from "./rules.mjs";

const email = (n) => "x".repeat(n - 7) + "@a.test";
const inputs = ["user-create.email", "user-edit.email"];
const apis = ["createUser.email", "updateUserById.email"];
const edit = inputs[1];
test("M36.1: resolve shared rules once, distinguish omission from denial", async () => {
  const original = await proposal();
  const compare = (a, b) => compareUses(a, b, original.controls, original.api);
  const next = structuredClone(original);
  next.rules.length.value = 100;
  const a = resolveUses(original),
    b = resolveUses(next);
  assert.deepEqual(resolveUses(await proposal()), a);
  const cases = [];
  for (const [version, accepted] of [
    [a, [true, true, false, false, false]],
    [b, [true, true, true, true, false]],
  ]) {
    for (const id of inputs) {
      const field = version[id];
      for (const [i, n] of [49, 50, 51, 100, 101].entries()) {
        const value = email(n);
        assert.equal(value.length, n);
        const actual = submit(field, value, "editor");
        assert.deepEqual(
          actual,
          accepted[i] ? { errors: [], body: { email: value } } : { errors: ["length"] },
        );
        assert.equal(value.slice(0, field.maxLength).length, Math.min(n, version === a ? 50 : 100));
        cases.push([id, n, actual]);
      }
    }
  }
  assert.equal(cases.length, 20);
  assert.deepEqual(submit(b[inputs[0]], "", "editor"), { errors: ["required"] });
  assert.deepEqual(submit(b[edit], "", "editor"), { errors: [], body: {} });
  for (const actor of [undefined, "viewer"])
    assert.deepEqual(submit(b[edit], "", actor), { errors: [actor ? "forbidden" : "unknown"] });
  assert.deepEqual(submit(b[edit], "bad", "admin"), { errors: ["format"] });
  assert.equal(b[edit].label, "通知先");
  const renamed = structuredClone(original);
  renamed.master.label = "連絡用メール";
  const c = resolveUses(renamed);
  assert.equal(c[edit].label, "通知先");
  assert.equal(c[inputs[0]].label, "連絡用メール");
  const strict = structuredClone(original);
  strict.rules.format.exclude = "a.test";
  const d = resolveUses(strict);
  for (const id of inputs) {
    assert.deepEqual(submit(d[id], email(49), "admin"), { errors: ["format"] });
    assert.deepEqual(submit(d[id], "a@ok.test", "admin"), { errors: [], body: { email: "a@ok.test" } });
    assert.deepEqual(submit(c[id], email(49), "admin"), submit(a[id], email(49), "admin"));
  }
  const reset = structuredClone(original);
  delete reset.uses[1].exception;
  const restored = resolveUses(reset);
  assert.equal(restored[edit].label, a[inputs[0]].label);
  assert.deepEqual(submit(restored[edit], "", "admin"), { errors: ["required"] });
  assert.deepEqual(compare(a, restored).changed, {
    inputs: [edit],
    requests: [apis[1]],
    tests: [edit + ".required", edit + ".label"],
  });
  assert.deepEqual(submit(b[edit], "a@a.test", "unassigned"), { errors: ["unknown"] });
  assert.deepEqual(submit(d[edit], "", "editor"), { errors: [], body: {} });
  assert.deepEqual(submit(d[inputs[0]], "", "editor"), { errors: ["required"] });
  const expected = (rule) => ({ inputs, requests: apis, tests: inputs.map((id) => id + "." + rule) });
  const length = compare(a, b);
  assert.deepEqual(length.changed, expected("length"));
  assert.deepEqual(compare(a, d).changed, expected("format"));
  assert.deepEqual(compare(a, c).changed, {
    inputs: [inputs[0]],
    requests: [],
    tests: [inputs[0] + ".label"],
  });
  assert.deepEqual(compare(a, a).changed, { inputs: [], requests: [], tests: [] });
  assert.deepEqual(length.unknown, []);
  for (const key of [
    "user-list.email",
    "user-edit.altEmail",
    "getUserById",
    "listUsers",
    ...inputs.map((id) => id + ".format"),
  ])
    assert.ok(length.unchanged.includes(key), key);
  const times = Array.from({ length: 9 }, () => {
    const start = performance.now();
    compare(a, b);
    return performance.now() - start;
  }).sort((x, y) => x - y);
  console.log("M36.1 impact", JSON.stringify({ medianMs: times[4], maxMs: times[8], length, fields: b }));
  console.log("M36.1 requests", JSON.stringify(cases));
});
test("M36.1: reject broken references, implicit exceptions and API mismatches", async () => {
  const clean = await proposal();
  const api = structuredClone(clean.api);
  const fields = resolveUses(clean);
  assert.deepEqual(checkContract(fields, clean.api), []);
  assert.deepEqual(clean.api, api);
  for (const [fault, change] of [
    ["missing", (p) => (p.uses[0].ref = "absent")],
    ["cycle", (p) => (p.master.ref = p.master.id)],
    ["duplicate", (p) => p.uses.push(p.uses[0])],
    ["reason", (p) => delete p.uses[1].exception.reason],
    ["override", (p) => (p.uses[1].pattern = "copy")],
    ["override", (p) => (p.uses[1].exception.maxLength = 200)],
    ["override", (p) => (p.uses[1].type = "number")],
  ]) {
    const broken = structuredClone(clean);
    change(broken);
    assert.throws(
      () => resolveUses(broken),
      (e) => {
        console.log("M36.1 fault", e.message);
        return e.message.includes(fault) && e.message.includes("EmailField");
      },
    );
    assert.deepEqual(resolveUses(clean), fields);
  }
  clean.rules.length.value = 100;
  const fixed = structuredClone(api);
  fixed.components.schemas.UserInput.properties.email.maxLength = 50;
  fixed.components.schemas.OptionalEmail.required = ["email"];
  const before = structuredClone(fixed);
  const issues = checkContract(resolveUses(clean), fixed);
  assert.deepEqual(
    issues.map((i) => i.code),
    ["maxLength", "required"],
  );
  for (const item of issues) {
    assert.match(item.at, /user-.*email/);
    assert.match(item.apiAt, /schemas.*(maxLength|required)/);
  }
  assert.deepEqual(fixed, before);
  api.paths["/users"].post.requestBody.content["application/json"].schema = { allOf: [] };
  assert.equal(checkContract(fields, api)[0].code, "unresolved");
  const report = compareUses(fields, fields, clean.controls, api);
  assert.deepEqual(report.unknown, ["createUser"]);
  assert.ok(!report.unchanged.includes("createUser.email"));
  console.log("M36.1 conflicts", JSON.stringify(issues));
});
