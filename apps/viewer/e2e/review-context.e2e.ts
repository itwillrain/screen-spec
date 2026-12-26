import { test, expect, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
test("同じ対象の設計往復と履歴移動で閲覧者を維持し、明示リセットで解除", async ({ page }) => {
  await page.goto("/?screen=user-edit&userId=u-002");
  const actor = page.getByLabel("操作者");
  await actor.selectOption("viewer");
  await button(page, "設計詳細を開く").click();
  await expect(actor).toBeHidden();
  await button(page, "DSLで操作を確認").click();
  await expect(actor).toHaveValue("viewer");
  await expect(button(page, "編集する")).toBeDisabled();
  await page.goBack();
  await expect(button(page, "DSLで操作を確認")).toBeVisible();
  await page.goForward();
  await expect(actor).toHaveValue("viewer");
  await button(page, "初期状態に戻す").click();
  await expect(actor).toHaveValue("admin");
});
test("項目を確認しても編集対象、未保存の入力とエラーを維持する", async ({ page }) => {
  await page.goto("/?screen=notification-edit&notificationId=N2");
  const ui = page.locator(".dsl-review");
  const title = ui.getByLabel("タイトル", { exact: true });
  await title.fill("検証中の件名");
  await ui.getByRole("textbox", { name: "本文", exact: true }).fill("未保存の本文");
  await ui.getByLabel("日時を指定して公開").check();
  const date = ui.getByLabel("公開日時（日本時間）");
  await date.fill("2000-01-01T09:00");
  await button(page, "保存する").click();
  await expect(ui.getByRole("alert")).toContainText("現在より後");
  await button(page, "設計詳細を開く").click();
  await page.getByRole("tab", { name: "項目", exact: true }).click();
  await page.locator("[data-screen-element=publishAt]").first().click();
  await page.locator(".field-detail").getByRole("button", { name: "詳細を閉じる" }).click();
  await button(page, "DSLで操作を確認").click();
  await expect(page).toHaveURL(/notificationId=N2/);
  await expect(title).toHaveValue("検証中の件名");
  await expect(ui.getByRole("textbox", { name: "本文", exact: true })).toHaveValue("未保存の本文");
  await expect(date).toHaveValue("2000-01-01T09:00");
  await expect(ui.getByRole("alert")).toContainText("現在より後");
  expect(
    await page.evaluate(() => JSON.stringify([location.href, history.state, localStorage, sessionStorage])),
  ).not.toContain("未保存の本文");
});
test("公開日時の直リンクで静的定義と実行結果を区別", async ({ page }) => {
  await page.goto("/?screen=notification-edit&tab=fields&field=publishAt");
  const pane = page.locator(".field-detail");
  await expect(pane).toContainText("静的定義");
  const result = pane.getByRole("region", { name: "操作時の入力条件" });
  for (const [name, outcome] of [
    ["即時", "非表示 · 送信可"],
    ["予約・空欄", "表示 · DSLで拒否"],
    ["予約・過去", "表示 · 送信前に拒否"],
    ["予約・未来", "表示 · 送信可"],
  ]) {
    await expect(result.locator("dl > div").filter({ hasText: name }).locator("dd")).toContainText(outcome);
  }
  for (const value of [
    "作成する",
    "createSaveButton",
    "create",
    "保存する",
    "saveButton",
    "日本時間",
    "分単位",
    "予約時は必須",
  ])
    await expect(result).toContainText(value);
});
test("設計を開いたとき原文が更新されていれば以前の結果を無効化", async ({ page }) => {
  let revision = "a";
  await page.route("**/dsl/user-edit.json", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), revision } });
  });
  await page.goto("/?screen=user-edit");
  await page.getByLabel("操作者").selectOption("viewer");
  revision = "b";
  await button(page, "設計詳細を開く").click();
  await expect(page.getByText(/仕様が変更されたため/)).toBeVisible();
  await button(page, "DSLで操作を確認").click();
  await expect(page.getByLabel("操作者")).toHaveValue("admin");
  await expect(page.getByText(/仕様が変更されたため/)).toBeVisible();
});
test("同じ画面でも別IDに下書きを持ち込まない", async ({ page }) => {
  await page.goto("/?screen=notification-edit&notificationId=N2");
  const title = page.getByRole("textbox", { name: "タイトル", exact: true });
  await title.fill("N2の未保存入力");
  await page.evaluate(() => {
    history.pushState({ viewer: "test-N1" }, "", "?screen=notification-edit&notificationId=N1");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(title).toHaveValue("定期メンテナンス");
});
test("日時欄の表示だけでは必須と判定しない", async ({ page }) => {
  await page.route("**/dsl/notification-edit.json", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.ir.actions = json.ir.actions.filter((a: { name: string }) => a.name !== "create");
    await route.fulfill({ response, json });
  });
  await page.goto("/?screen=notification-edit&tab=fields&field=publishAt");
  await expect(page.locator(".field-detail")).toContainText("操作時の入力条件は未確認");
});
test("高速で戻っても版の確認を中断しない", async ({ page }) => {
  let count = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/dsl/user-edit.json", async (route) => {
    const response = await route.fetch();
    if (++count > 1) await gate;
    await route.fulfill({ response, json: { ...(await response.json()), revision: String(count) } });
  });
  await page.goto("/?screen=user-edit");
  await page.getByLabel("操作者").selectOption("viewer");
  await button(page, "設計詳細を開く").click();
  await expect.poll(() => count).toBe(2);
  await button(page, "DSLで操作を確認").click();
  release();
  await expect(page.getByText(/仕様が変更されたため/)).toBeVisible();
});
for (const width of [320, 375]) {
  test("新規の予約入力を設計往復後も維持 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto("/?screen=notification-edit");
    const ui = page.locator(".dsl-review");
    const title = ui.getByRole("textbox", { name: "タイトル", exact: true });
    await title.fill("予約のお知らせ");
    await ui.getByRole("textbox", { name: "本文", exact: true }).fill("公開前");
    await ui.getByLabel("配信先").selectOption("email");
    await ui.getByLabel("日時を指定して公開").check();
    const date = ui.getByLabel("公開日時（日本時間）");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await button(page, "作成する").click();
    await expect(date).toBeFocused();
    await date.fill("2099-01-02T09:10");
    await button(page, "設計詳細を開く").click();
    await expect(button(page, "DSLで操作を確認")).toBeVisible();
    await page.goBack();
    await expect(title).toHaveValue("予約のお知らせ");
    await expect(ui.getByLabel("配信先")).toHaveValue("email");
    await expect(date).toHaveValue("2099-01-02T09:10");
    expect(await date.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width);
  });
}
