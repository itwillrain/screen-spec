import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { createCompiledRuntime, type FlowIr, type ScreenIr } from "../src/runtime.js";
const file = (name: string) =>
  readFileSync(new URL("../../../crates/screen-model/tests/" + name, import.meta.url), "utf8");
const flow: FlowIr = JSON.parse(file("exchange.generated.json"));
const weekly = JSON.parse(file("weekly.generated.json")) as { format: "array-v1" };
function session() {
  return createCompiledRuntime(flow);
}
const read = (s: ReturnType<typeof session>, csv = "file") => {
  const req = s.input("read", { csv });
  if (!req || !req.id) throw new Error("read rejected");
  return req.id;
};
test("CSV: same missing / zero / positive cases as the Rust machine", () => {
  const rows = file("exchange-apply.csv").trim().split(/\r?\n/).slice(1);
  expect(rows).toHaveLength(8);
  for (const row of rows) {
    const [count, mode, result] = row.split(",");
    const s = session();
    const id = read(s);
    expect(s.received("count")).toBeUndefined();
    const ok = s.reply(id, "success", {
      candidate: "new",
      ...(count === "missing" ? {} : { count: Number(count) }),
    });
    expect(ok).toBe(result === "invalid" ? false : null);
    expect(s.received("count")).toBe(count === "missing" ? undefined : Number(count));
    const replace = mode === "true";
    expect(s.available("apply", { replace })).toBe(result === "replace" || result === "append");
    expect(s.input("apply", { replace })).toEqual(
      result === "invalid" || result === "denied"
        ? false
        : { id: null, name: "updatePlan", args: { candidate: "new", replace: result === "replace" } },
    );
  }
});
test("CSV: refresh, invalid update, reload failure, cancel, and late delivery", () => {
  const s = session(),
    first = read(s);
  expect(s.input("read", { csv: "duplicate" })).toBe(false);
  expect(s.input("refresh", {})).toBe(false);
  expect(s.reply(first, "success", { count: 2, candidate: "old" })).toBeNull();
  const second = read(s, "next");
  expect(s.received("count")).toBeUndefined();
  expect(s.snapshot().data.candidate).toBeNull();
  const req = s.input("refresh", { csv: "newest" });
  if (!req || !req.id) throw new Error("refresh");
  expect(s.reply(second, "success", { count: 4, candidate: "late" })).toBe(false);
  expect(s.reply(req.id, "failure", { error: "invalid" })).toBeNull();
  expect(s.snapshot()).toEqual({ state: "failed", data: { candidate: null, count: 0, error: "invalid" } });
  const third = read(s);
  expect(s.cancel(third, "cancelRead")).toBeNull();
  expect(s.reply(third, "success", { candidate: "late", count: 2 })).toBe(false);
  expect(s.snapshot().state).toBe("idle");
  expect(s.input("apply", { replace: true })).toBe(false);
});
test("CSV: bad count or replace does not settle or mutate a valid session", () => {
  const s = session(),
    id = read(s),
    other = session();
  read(other);
  expect(other.reply(id, "success", { candidate: "x", count: 1 })).toBe(false);
  for (const count of [-1, 0.5, 2 ** 32, null, "0", true])
    expect(s.reply(id, "success", { candidate: "x", count })).toBe(false);
  expect(s.reply(id, "success", { candidate: "x", count: 1 })).toBeNull();
  expect(s.input("apply", { replace: "false" })).toBe(false);
  expect(s.snapshot().state).toBe("preview");
});
test("weekly: absence inherits; explicit zero, out-of-period drafts, failure and reordering", () => {
  const a = { member: "a:b", week: "c", standard: 80, inPeriod: true };
  const b = { member: "a", week: "b:c", standard: 30, inPeriod: true, override: 0 };
  for (const rows of [
    [a, b],
    [b, a],
  ]) {
    const table = createCompiledRuntime(weekly, rows);
    const k = ["a:b", "c"] as const;
    expect(table.get(k, "effective")).toBe(80);
    expect(table.get(["a", "b:c"], "effective")).toBe(0);
    table.edit(k, 50);
    table.setField(k, "inPeriod", false);
    expect(table.edit(k, 10)).toBe(false);
    expect(table.get(k, "display")).toBe(0);
    table.setField(k, "inPeriod", true);
    expect(table.get(k, "effective")).toBe(50);
    table.apply(false);
    expect(table.applied(k)).toBeUndefined();
    table.apply(true);
    expect(table.applied(k)).toBe(50);
    table.edit(k, "");
    expect(table.get(k, "effective")).toBe(80);
  }
});
test("screen: same entry accepts screen IR and rejects unknown formats", () => {
  const ir = JSON.parse(file("room.generated.json")) as ScreenIr;
  const s = createCompiledRuntime(ir);
  expect(s.send("power")).toMatchObject([{ api: "Lab.setPower", args: [true] }]);
  expect(() => createCompiledRuntime({ ...ir, version: 99 } as unknown as ScreenIr)).toThrow();
});
