import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { initial, latest, pending, reselected, outgoing } from "./csv-expectations.mjs";

const url = new URL(process.argv[2]);
url.searchParams.set("screen", "yabane-exchange");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url.href);
  const panel = page.locator('main [data-screen="yabane-exchange"]');
  const button = (name) => panel.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const status = panel.locator(':scope > p[role="status"]');
  const box = panel.getByRole("checkbox", { name: "既存の計画を入れ替える" });
  const apply = button("計画に反映");
  const missing = [];

  async function check(want, message) {
    await expect(status).toBeVisible();
    await expect(status).toHaveText(message);
    for (const [label, text] of [
      ["状態", want.state],
      ["反映操作", want.allowed ? "操作可能" : "操作不可"],
      ["受信した候補数", want.count === null ? "未観測" : want.count + "件"],
      ["入替欄", want.visible ? "表示" : "非表示"],
      ["入替", want.replace ? "あり" : "なし"],
    ]) {
      const value = panel
        .locator("dt")
        .filter({ hasText: new RegExp("^" + label + "$") })
        .locator("+ dd");
      await expect(value).toBeVisible();
      await expect(value).toHaveText(text);
    }
    await expect(apply).toBeVisible();
    await expect(apply).toBeEnabled({ enabled: want.allowed });
    await expect(box).toBeVisible({ visible: want.visible });
    if (want.visible) await expect(box).toBeChecked({ checked: want.replace });
  }

  async function seed() {
    await click("初期状態に戻す");
    await click("2件を受信");
    await box.check();
    await check(initial, "入力を受理");
  }

  async function submit(want) {
    await apply.click();
    await expect(status).toBeVisible();
    await expect(status).toHaveText(/^updatePlan /);
    // Mock names differ from the independent scenario IDs.
    const names = { prior: "sample", B: "fresh" };
    const args = outgoing(want);
    assert.deepEqual(JSON.parse((await status.innerText()).slice("updatePlan ".length)), {
      ...args,
      candidate: names[args.candidate],
    });
    await expect(apply).toBeDisabled();
  }

  await seed();
  await submit(initial);
  console.log("PASS prior / true");

  for (const scenario of ["late failure", "reselect", "success before B", "success after B"]) {
    await seed();
    await click("Aを読込");
    await check(pending, "Aを要求");
    await click("Bを再読込");
    await check(pending, "Bを要求");
    const before = scenario === "success before B";
    if (!before) {
      await click("B成功（2件）");
      await check(latest, "B成功を受理");
    }
    if (scenario === "late failure") {
      await click("A失敗（遅延）");
      await check(latest, "Aの遅延失敗を拒否");
    } else if (scenario === "reselect") {
      await box.check();
      await check(reselected, "入力を受理");
    } else {
      const reply = button("A成功（遅延）");
      if (!(await reply.isVisible())) {
        missing.push(scenario);
        continue;
      }
      await reply.click();
      await check(before ? pending : latest, "Aの遅延成功を拒否");
      if (before) {
        await click("B成功（2件）");
        await check(latest, "B成功を受理");
      }
    }
    await submit(scenario === "reselect" ? reselected : latest);
    console.log("PASS", scenario);
  }
  assert.deepEqual(errors, []);
  for (const name of missing) console.log("UNOBSERVED", name);
  if (process.argv.includes("--require-late-success")) assert.deepEqual(missing, []);
} finally {
  await browser.close();
}
