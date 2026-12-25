import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { acceptance } from "./acceptance.mjs";
import { cartSource, compile } from "../ir-verification/compile.mjs";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";

const [phase, path] = process.argv.slice(2);
if (phase === "source" && !path) {
  console.log(cartSource());
} else {
  assert.ok(
    ["before", "after"].includes(phase) && /\.(screen|mjs)$/.test(path),
    "before|after <file.screen|file.mjs>",
  );
  const open = path.endsWith(".screen")
    ? compiled(compile(readFileSync(path, "utf8")))
    : (await import(pathToFileURL(path).href)).open;
  acceptance(open, phase === "after");
  console.log("PASS", phase, path);
}

function compiled(ir) {
  return () => {
    const cart = createCompiledRuntime(ir, { items: [{ id: "chair", quantity: 2, limit: 3 }] });
    function quote(out, id, total) {
      assert.equal(out.length, 1);
      assert.equal(out[0].api, "Store.quote");
      assert.deepEqual(cart.reply(out[0].id, { kind: "success", result: { id, total } }), []);
    }
    return {
      read: (name) => cart.read("CartBody." + name),
      set: (name, value) => assert.deepEqual(cart.send("CartBody." + name, { value }), []),
      quote: () => quote(cart.send("CartBody.retry"), "A", 1200),
      changeQuantity: () =>
        quote(cart.send("CartBody.item.quantity", { key: ["chair"], value: 3 }), "B", 1800),
      next() {
        const accepted = cart.send("CartBody.next") !== false;
        assert.equal(cart.snapshot().state, accepted ? "reviewing" : "ready");
        return accepted;
      },
      back: () => assert.deepEqual(cart.send("Review.back"), []),
      submit() {
        const out = cart.send("Review.submit");
        assert.equal(out.length, 1);
        assert.equal(out[0].api, "Store.createOrder");
        return out[0].args[0];
      },
    };
  };
}
