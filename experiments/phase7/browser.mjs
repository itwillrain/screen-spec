import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createCompiledRuntime, toViewerIr } from "@screen-spec/core/runtime";
import { cartInput, catalogSelection } from "./handoff.mjs";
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
    source: ir.name === "Air" ? "air.screen" : "deliveryChange().source",
    sequence,
    expected,
    runtime,
    actual,
  });
  if (actual === undefined || runtime === undefined || !item || item.line === null)
    throw new Error("Unobserved " + detail);
  if (runtime !== expected || actual !== expected) throw new Error("Mismatch " + detail);
}

// Expected order request positions (one-based), independent of either implementation.
const cases = {
  U2: ["ordering", [6]],
  U1: ["checking", [6]],
  R3: ["ready", []],
  R1: ["ready", []],
  P1: ["ready", [6]],
  P2: ["ready", [6]],
  declined: ["ready", [6]],
  cancel: ["completed", [8]],
  quantityRecovery: ["completed", [9]],
  reconsent: ["completed", [6, 11]],
  retry: ["completed", [6, 10]],
};
async function visibleControl(locator) {
  if ((await locator.count()) !== 1) return undefined;
  return locator.isVisible();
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
    const accepted = !(
      index === paths[id][0].length - 1 && ["U2", "U1", "R3", "R1", "P1", "P2"].includes(id)
    );
    let calls;
    if (step.send) {
      calls = rt.send(step.send, step.input);
      const target = control(step.send);
      compare(
        ir,
        step.send,
        sequence,
        accepted,
        calls !== false,
        (await visibleControl(target)) ? await target.isEnabled() : undefined,
      );
      if (step.input?.key) {
        await target.fill(String(step.input.value));
        await target.blur();
      } else if (step.input) await target.setChecked(step.input.value);
      else if (accepted) await target.click();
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
    // Read the observable controls in one browser round trip. Missing nodes
    // must not turn into false, zero or a successful negative check.
    const actual = await page.evaluate(() => {
      const find = (id) => document.getElementById(id);
      const orders = find("orders")?.textContent;
      const submit = find("Review.submit");
      return {
        count: orders?.trim() ? Number(orders) : undefined,
        submit: submit?.getClientRects().length ? !submit.matches(":disabled") : undefined,
        consent: find("CartBody.consent")?.checked,
        route: find("CartBody.route")?.checked,
      };
    });
    const snapshot = rt.snapshot();
    const expectedCount = cases[id][1].filter((stepNumber) => stepNumber <= index + 1).length;
    compare(ir, "Review.submit", sequence, expectedCount, count, actual.count);
    const expectedSubmit = step.send === "CartBody.next" && accepted;
    compare(ir, "Review.submit", sequence, expectedSubmit, rt.available("Review.submit"), actual.submit);
    if (step.reply?.kind === "failure" || step.send === "CartBody.item.quantity") {
      compare(ir, "CartBody.consent", sequence, false, snapshot.data.agreed, actual.consent);
    }
    if (index >= 3 && id !== "R1") {
      compare(ir, "CartBody.route", sequence, true, snapshot.data.routeChecked, actual.route);
    }
  }
  compare(
    ir,
    "Review.submit",
    sequence,
    cases[id][0],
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
      await visibleControl(page.locator("#acknowledge")),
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

async function assess(page, catalog, ir, { limit, required, allowFour, allowWithoutRoute }) {
  const products = [
    { id: "desk", quantity: 1, limit: 1 },
    { id: "chair", quantity: 2, limit },
  ];
  const pick = (n) => catalogSelection(catalog, products, "chair", n);
  if (allowFour) assert.equal(pick(4).quantity, 4);
  else assert.throws(() => pick(4), /Rejected selection/);
  const initial = cartInput(catalog, ir, pick(2));
  const rt = createCompiledRuntime(toViewerIr(ir).program, initial);
  await page.setContent(checkout);
  await page.evaluate(mountCheckout, { item: initial.items[0], requireRoute: required });
  const quantity = page.getByLabel("数量");
  await quantity.fill("4");
  await quantity.blur();
  const change = (value) => rt.send("CartBody.item.quantity", { key: ["chair"], value });
  let calls = change(4);
  compare(
    ir,
    "CartBody.item.quantity",
    ["select chair", "4"],
    allowFour,
    calls !== false,
    await quantity.evaluate((el) => el.checkValidity()),
  );
  if (!allowFour) {
    await quantity.fill("3");
    await quantity.blur();
    calls = change(3);
  }
  const n = allowFour ? 4 : 3;
  assert.equal(calls[0].args[0][0].quantity, n);
  const response = { kind: "success", result: { id: "offer", total: n * 600 } };
  assert.deepEqual(rt.replyScreen(calls[0].id, response), []);
  await page.evaluate((r) => window.receive(r), response);
  await page.getByLabel("金額同意").check();
  rt.send("CartBody.consent", { value: true });
  const next = page.getByText("購入手続きへ");
  compare(
    ir,
    "CartBody.next",
    ["quote", "consent"],
    allowWithoutRoute,
    rt.available("CartBody.next"),
    await next.isEnabled(),
  );
  if (!allowWithoutRoute) {
    await page.getByLabel("搬入確認").check();
    rt.send("CartBody.route", { value: true });
  }
  await next.click();
  assert.deepEqual(rt.send("CartBody.next"), []);
  await page.getByText("確定", { exact: true }).click();
  assert.deepEqual(rt.send("Review.submit")[0].args, ["offer"]);
  assert.equal(await page.locator("#orders").textContent(), "1");
}

export async function verifyBrowser(cart, sensor, { catalog, optional }) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/google-chrome" });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(2500);
    // The two changes must also work independently.
    await assess(page, catalog, optional, {
      limit: 3,
      required: false,
      allowFour: false,
      allowWithoutRoute: true,
    });
    await assess(page, catalog, optional, {
      limit: 4,
      required: false,
      allowFour: true,
      allowWithoutRoute: true,
    });
    await assess(page, catalog, cart, {
      limit: 3,
      required: true,
      allowFour: false,
      allowWithoutRoute: false,
    });
    await assess(page, catalog, cart, {
      limit: 4,
      required: true,
      allowFour: true,
      allowWithoutRoute: false,
    });
    // Reuse one browser, with at most two independent pages.
    const other = await browser.newPage();
    other.setDefaultTimeout(2500);
    const orders = Object.keys(cases);
    await Promise.all(
      [page, other].map(async (target, index) => {
        for (let i = index; i < orders.length; i += 2) await runOrder(target, cart, orders[i], false);
      }),
    );
    await other.close();
    for (const seen of [false, true]) await recover(page, sensor, seen, false);
    await page.locator("#acknowledge").evaluate((element) => element.remove());
    const missing = await visibleControl(page.locator("#acknowledge"));
    assert.throws(() => compare(sensor, "acknowledge", ["missing"], false, false, missing), /Unobserved/);
    await assert.rejects(runOrder(page, cart, "U2", true), /Mismatch.*Review.submit/);
    await assert.rejects(recover(page, sensor, true, true), /Mismatch.*acknowledge.*missing.*alert/);
  } finally {
    await browser.close();
  }
}
