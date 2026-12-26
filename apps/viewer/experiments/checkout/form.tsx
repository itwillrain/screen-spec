import { createRoot } from "react-dom/client";
import { createCompiledRuntime, toViewerIr, type ScreenIr } from "@screen-spec/core/runtime";
import { screenHooks } from "../../examples/screen-hooks";
import type { Inputs, Item } from "./inputs.generated";
import cart from "./cart.json";

const item: Item = { id: "chair", quantity: 2, limit: 3 };
const runtime = createCompiledRuntime(toViewerIr(cart as unknown as ScreenIr).program, { items: [item] });
const calls: { id: string; api: string; args: unknown[] }[] = [];
Object.assign(window, { calls });
const listeners = new Set<() => void>();
function refresh(result: ReturnType<typeof runtime.send>) {
  if (Array.isArray(result)) calls.push(...result);
  for (const listener of listeners) listener();
}
function snapshot() {
  const data = runtime.snapshot().data as Omit<Inputs, "quantity"> & { items: Item[] };
  const inputs: Inputs = {
    quantity: data.items[0].quantity,
    agreed: data.agreed,
    routeChecked: data.routeChecked,
  };
  return {
    ...inputs,
    showConsent: runtime.visible("CartBody.consent"),
    next: runtime.available("CartBody.next"),
    submit: runtime.available("Review.submit"),
  };
}
const store = {
  snapshot,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  send(id: string, value?: unknown, key?: string[]) {
    refresh(runtime.send(id, { value, key }));
  },
};
const { useField, useValue, useEvent } = screenHooks<typeof store>()(
  {
    quantity: (s, value) => s.send("CartBody.item.quantity", value, [item.id]),
    agreed: (s, value) => s.send("CartBody.consent", value),
    routeChecked: (s, value) => s.send("CartBody.route", value),
  },
  {
    next: { allowed: (v) => v.next, run: (s) => s.send("CartBody.next") },
    submit: { allowed: (v) => v.submit, run: (s) => s.send("Review.submit") },
  },
);
function Form() {
  const quantity = useField(store, "quantity");
  const consent = useField(store, "agreed");
  const route = useField(store, "routeChecked");
  const next = useEvent(store, "next");
  const submit = useEvent(store, "submit");
  return (
    <form>
      <input
        aria-label="数量"
        type="number"
        value={quantity.value}
        onChange={(e) => quantity.set(e.currentTarget.valueAsNumber)}
      />
      {useValue(store, "showConsent") && (
        <label>
          <input
            type="checkbox"
            checked={consent.value}
            onChange={(e) => consent.set(e.currentTarget.checked)}
          />
          金額同意
        </label>
      )}
      <label>
        <input type="checkbox" checked={route.value} onChange={(e) => route.set(e.currentTarget.checked)} />
        搬入確認
      </label>
      <button type="button" disabled={!next.allowed} onClick={next.run}>
        確認へ
      </button>
      <button type="button" disabled={!submit.allowed} onClick={submit.run}>
        注文を確定
      </button>
    </form>
  );
}
function quote() {
  const request = calls.at(-1);
  if (request?.api === "Store.quote")
    refresh(runtime.replyScreen(request.id, { kind: "success", result: { id: "offer", total: 1200 } }));
}
createRoot(document.getElementById("root")!).render(
  <>
    <Form />
    <button type="button" onClick={quote}>
      見積成功
    </button>
  </>,
);
