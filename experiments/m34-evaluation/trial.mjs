import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deliveryChange, edit } from "../ir-verification/delivery.mjs";
import { pathToFileURL } from "node:url";
import { acceptance } from "./acceptance.mjs";
import { cartSource, compile } from "../ir-verification/compile.mjs";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";

const [phase, path] = process.argv.slice(2);
if (phase === "rehearse" && !path) {
  await rehearse();
} else if (phase === "fix-source") {
  assert.ok(path === "manual" || path === "dsl", "fix-source manual|dsl");
  process.stdout.write(fixInputs()[path]);
} else if (phase === "source" && !path) {
  console.log(cartSource());
} else {
  assert.ok(
    ["before", "after", "fix-before"].includes(phase) && /\.(screen|mjs)$/.test(path),
    "before|after|fix-before <file.screen|file.mjs>",
  );
  const open = path.endsWith(".screen")
    ? compiled(compile(readFileSync(path, "utf8")))
    : (await import(pathToFileURL(path).href)).open;
  acceptance(open, phase !== "before", phase === "fix-before");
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

function fixInputs() {
  const { cart, form, source } = deliveryChange();
  const manual = readFileSync(new URL("./manual.mjs", import.meta.url), "utf8");
  const field = edit(manual, "consent: false", "consent: false, route: false");
  const fixed = edit(field, "quote && fields.consent", "quote && fields.consent && fields.route");
  return {
    cart,
    form,
    source,
    original: manual,
    field,
    fixed,
    manual: edit(fixed, "fields.consent = false;", ""),
    dsl: edit(source, "agreed = false\n    call Store.quote", "call Store.quote"),
  };
}

async function rehearse() {
  const {
    cart,
    form,
    source,
    original: manual,
    field,
    fixed,
    manual: staleManual,
    dsl: staleDsl,
  } = fixInputs();
  const dir = mkdtempSync(join(tmpdir(), "forms-"));
  try {
    async function pair(name, js, screen) {
      const file = join(dir, name + ".mjs");
      writeFileSync(file, js);
      return [(await import(pathToFileURL(file).href)).open, compiled(compile(screen))];
    }
    for (const open of await pair("before", manual, cart)) {
      acceptance(open, false);
      assert.throws(() => acceptance(open, true), /搬入確認の初期値/);
    }
    for (const open of await pair("field", field, form)) {
      assert.throws(() => acceptance(open, true), /R1 搬入未確認/);
    }
    for (const open of await pair("stale", staleManual, staleDsl)) {
      acceptance(open, true, true);
      assert.throws(() => acceptance(open, true), /R3 再同意/);
    }
    for (const open of await pair("fixed", fixed, source)) acceptance(open, true);
    console.log("PASS manual + DSL: before, missing field, R1, R3, fixed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
