import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createCompiledRuntime, toViewerIr } from "@screen-spec/core/runtime";
import { paths } from "./checkout.mjs";
import { mountAir, mountCheckout } from "./demo.mjs";

const checkout = `<main><h1>注文確認</h1>
<input aria-label="数量" type="number" value="2" id="CartBody.item.quantity">
<button id="CartBody.retry">再計算</button>
<label><input type="checkbox" id="CartBody.consent">金額同意</label>
<label><input type="checkbox" id="CartBody.route">搬入確認</label>
<button id="CartBody.next">購入手続きへ</button><button id="Review.back">戻る</button>
<button id="Review.submit">確定</button><output id="orders">0</output><output id="status"></output></main>`;
const air = `<main><h1>室内環境</h1><button id="alert">高値</button><button id="missing">欠測</button>
<button id="normal">通常値</button><button id="acknowledge">換気を確認</button><output id="status"></output></main>`;

function compare(ir, field, sequence, expected, runtime, actual) {
  const item = toViewerIr(ir).items.find((v) => v.id === field);
  const detail = JSON.stringify({
    screen: ir.name,
    field,
    line: item?.line,
    sequence,
    expected,
    runtime,
    actual,
  });
  if (actual === undefined || runtime === undefined || !item) throw new Error("Unobserved " + detail);
  if (runtime !== expected || actual !== expected) throw new Error("Mismatch " + detail);
}

async function runOrder(page, ir, id, duplicate) {
  await page.setContent(checkout);
  await page.evaluate(mountCheckout, { duplicate });
  const rt = createCompiledRuntime(toViewerIr(ir).program, {
    items: [{ id: "chair", quantity: 2, limit: 3 }],
  });
  const sequence = [],
    requests = new Map();
  const control = (key) => page.locator('[id="' + key + '"]');
  let count = 0;
  for (const [index, step] of paths[id][0].entries()) {
    sequence.push(step.send ?? step.reply.code ?? step.reply.kind);
    const accepted = !(index === paths[id][0].length - 1 && ["U2", "U1", "R3"].includes(id));
    let calls;
    if (step.send) {
      calls = rt.send(step.send, step.input);
      const target = control(step.send);
      compare(ir, step.send, sequence, accepted, calls !== false, await target.isEnabled());
      if (step.input?.key) {
        await target.fill(String(step.input.value));
        await target.blur();
      } else if (step.input) await target.setChecked(step.input.value);
      else await target.evaluate((el) => el.click());
    } else {
      calls = rt.replyScreen(requests.get(step.request), step.reply);
      assert.notEqual(calls, false);
      await page.evaluate((response) => window.receive(response), step.reply);
    }
    for (const call of calls || []) {
      requests.set(index, call.id);
      if (call.api === "Store.createOrder") count++;
    }
    const snapshot = rt.snapshot();
    const expectedCount = index >= { U2: 5, U1: 5, R3: Infinity, cancel: 7, quantityRecovery: 8 }[id] ? 1 : 0;
    compare(
      ir,
      "Review.submit",
      sequence,
      expectedCount,
      count,
      Number(await control("orders").textContent()),
    );
    const expectedSubmit = step.send === "CartBody.next" && accepted;
    compare(
      ir,
      "Review.submit",
      sequence,
      expectedSubmit,
      rt.available("Review.submit"),
      await control("Review.submit").isEnabled(),
    );
    if (index >= 3) {
      compare(
        ir,
        "CartBody.route",
        sequence,
        true,
        snapshot.data.routeChecked,
        await control("CartBody.route").isChecked(),
      );
    }
  }
  const expected = {
    U2: "ordering",
    U1: "checking",
    R3: "ready",
    cancel: "completed",
    quantityRecovery: "completed",
  };
  compare(
    ir,
    "Review.submit",
    sequence,
    expected[id],
    rt.snapshot().state,
    await control("status").textContent(),
  );
}

async function recover(page, ir, acknowledged, forget) {
  await page.setContent(air);
  await page.evaluate(mountAir, { forget });
  const rt = createCompiledRuntime(toViewerIr(ir).program);
  const sequence = [];
  const steps = [
    ["alert", true],
    ...(acknowledged ? [["acknowledge", false]] : []),
    ["missing", false],
    ["alert", !acknowledged],
    ["normal", false],
    ["alert", true],
  ];
  for (const [event, expected] of steps) {
    sequence.push(event);
    assert.deepEqual(rt.send(event), []);
    await page.locator("#" + event).click();
    compare(
      ir,
      "acknowledge",
      sequence,
      expected,
      rt.available("acknowledge"),
      await page.locator("#acknowledge").isVisible(),
    );
    if (event === "missing")
      compare(
        ir,
        "waiting",
        sequence,
        "判定保留",
        rt.read("waiting"),
        await page.locator("#status").textContent(),
      );
  }
}

export async function verifyBrowser(cart, sensor) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/google-chrome" });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(2500);
    for (const id of ["U2", "U1", "R3", "cancel", "quantityRecovery"]) await runOrder(page, cart, id, true);
    for (const seen of [false, true]) await recover(page, sensor, seen, false);
    await assert.rejects(runOrder(page, cart, "U2", true), /Mismatch.*Review.submit/);
    await assert.rejects(recover(page, sensor, true, true), /Mismatch.*acknowledge.*missing.*alert/);
  } finally {
    await browser.close();
  }
}
