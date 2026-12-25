import { createElement as h, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { createExchange, Exchange, useValue } from "./exchange.ts";

let reads = 0;
let renders = 0;
let pending;
const status = document.createElement("p");
document.body.append(status);
const store = createExchange({
  read() {
    status.textContent = "reads " + ++reads;
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
    });
  },
  apply(mode, tasks) {
    status.textContent += " " + mode + " " + tasks.join(",");
  },
});
function CountProbe() {
  const count = useValue(store, "count");
  useLayoutEffect(() => {
    document.body.dataset.renders = String(++renders);
  });
  return h("span", null, count);
}
const root = document.createElement("main");
document.body.append(root);
createRoot(root).render(
  h(
    "div",
    null,
    h(Exchange, { store }),
    h(CountProbe),
    h("button", { onClick: () => pending.reject(new Error("invalid")) }, "失敗"),
    h("button", { onClick: () => pending.resolve(["設計"]) }, "成功"),
  ),
);
