import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { createExchange, Exchange } from "./exchange.js";

function setup() {
  const read = vi.fn<() => Promise<readonly string[]>>();
  const apply = vi.fn();
  const store = createExchange({ read, apply });
  return { read, apply, store, render: () => renderToStaticMarkup(createElement(Exchange, { store })) };
}

it("読込中の再選択を拒否し、再読込失敗時は古い候補を反映できない", async () => {
  const { read, apply, store, render } = setup();
  read.mockResolvedValueOnce(["画面設計"]).mockRejectedValueOnce(new Error("工数列なし"));
  expect(render()).toContain('disabled=""');
  expect(render()).not.toContain("checkbox");
  expect(read).not.toHaveBeenCalled();
  const changed = vi.fn();
  const unsubscribe = store.subscribe(changed);
  await store.read();
  expect(render()).not.toContain("disabled");
  expect(render()).toContain('type="checkbox"');
  const pending = store.read();
  expect(store.snapshot()).toMatchObject({ state: "reading", count: 0, canApply: false });
  await store.read();
  expect(read).toHaveBeenCalledTimes(2);
  store.apply();
  await pending;
  expect(render()).toContain('role="alert"');
  expect(store.snapshot()).toMatchObject({ state: "failed", count: 0, canApply: false });
  store.apply();
  expect(apply).not.toHaveBeenCalled();
  expect(changed).toHaveBeenCalledTimes(4);
  unsubscribe();
  read.mockResolvedValueOnce([]);
  await store.read();
  expect(store.snapshot()).toMatchObject({ state: "preview", canApply: false });
  expect(changed).toHaveBeenCalledTimes(4);
});

it.each([
  [false, "append"],
  [true, "replace"],
] as const)("入替 %s で %s を一度だけ要求する", async (replace, branch) => {
  const { read, apply, store, render } = setup();
  read.mockResolvedValueOnce(["画面設計"]);
  await store.read();
  store.setReplace(replace);
  expect(render().includes('checked=""')).toBe(replace);
  expect(render()).toContain("計画に反映");
  expect(apply).not.toHaveBeenCalled();
  store.apply();
  store.apply();
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith(branch, ["画面設計"]);
  expect(store.snapshot().state).toBe("applied");
});
