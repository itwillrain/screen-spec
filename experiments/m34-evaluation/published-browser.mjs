import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const root = new URL(process.argv[2]);
const admin = {
  "audit-log": "AuditLog",
  "role-list": "RoleList",
  "role-detail": "RoleDetail",
  "notification-list": "NotificationList",
  "notification-detail": "NotificationDetail",
  "notification-edit": "NotificationEdit",
  "user-list": "UserList",
  "user-edit": "UserEdit",
};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  const errors = [];
  const overflow = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/\/ScreenEditor[-.]|\.screen\.yaml$/.test(new URL(r.url()).pathname)) errors.push(r.url());
  });
  const ui = page.locator("main .dsl-review");
  const button = (name) => ui.getByRole("button", { name, exact: true });
  const enter = () => page.keyboard.press("Enter");
  const tab = () => page.keyboard.press("Tab");
  const go = async (query) => {
    await page.goto(new URL("?screen=" + query, root).href);
    await expect(ui).toBeVisible();
  };
  const fit = async () => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    if (width > page.viewportSize().width)
      overflow.push({ url: page.url(), viewport: page.viewportSize().width, width });
  };
  for (const [id, name] of Object.entries(admin)) {
    await go(id + "&mode=edit");
    await expect(ui).toContainText("読み取り専用");
    await expect(ui.locator("pre")).toContainText("screen " + name + " ");
  }
  console.log("read-only", Object.keys(admin).length);
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await go("yabane-exchange");
    for (const count of [2, 0]) {
      const receive = button(count + "件を受信");
      await receive.press("Enter");
      await expect(receive).toBeFocused();
      await tab();
      if (count === 0) await tab();
      await expect(button("再生ボタンへ")).toBeFocused();
      await enter();
      await expect(button("全手順を再生")).toBeFocused();
      const timeline = ui.locator(".timeline");
      await expect(timeline).not.toContainText("1手を再生し");
      await enter();
      await expect(timeline).toContainText("1手を再生し、すべて");
      await tab();
      const source = button("この手順の定義へ");
      await expect(source).toBeFocused();
      await enter();
      await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/outcome success/);
      await page.goBack();
      await expect(source).toBeFocused();
      await expect(timeline).toContainText("1手を再生し、すべて");
      await expect(button("計画に反映")).toBeEnabled({ enabled: count > 0 });
      await fit();
      await button("初期状態に戻す").click();
      await expect(button("再生ボタンへ")).toHaveCount(0);
    }
    await go("yabane-weekly");
    const fact = (label, value) =>
      expect(
        ui
          .locator("dt")
          .filter({ hasText: new RegExp("^" + label + "$") })
          .locator("+ dd"),
      ).toHaveText(value);
    await fact("表示値", "0%");
    await fact("下書き", "50%");
    await fact("b / w1 表示値", "空欄");
    await fact("b / w1 実効値", "70%");
    await button("期間内に戻す").click();
    await fact("実効値", "50%");
    await button("0を入力").click();
    await fact("実効値", "0%");
    await button("空欄に戻す").click();
    await fact("実効値", "80%");
    await fit();
    await go("yabane-matrix");
    for (const [name, day, value, enabled] of [
      ["佐藤", "14", "0", true],
      ["佐藤", "21", "", true],
      ["鈴木", "14", "0", false],
      ["鈴木", "21", "30", true],
    ]) {
      const cell = ui.getByLabel(name + " 2026-12-" + day + "の週 稼働率");
      await expect(cell).toHaveValue(value);
      await expect(cell).toBeEnabled({ enabled });
    }
    await fit();
    await go("audit-log");
    await button("次へ").click();
    const rows = ui.getByRole("row");
    await expect(rows).toHaveCount(3);
    const last = await rows.allTextContents();
    await ui.getByLabel("次の取得を失敗させる").check();
    await button("検索する").click();
    await expect(ui.getByRole("alert")).toContainText("取得できませんでした");
    assert.deepEqual(await rows.allTextContents(), last);
    await button("検索する").click();
    await expect(rows).toHaveCount(21);
    await fit();
    await go("notification-list");
    await expect(button("機能追加のお知らせの詳細")).toBeVisible();
    await fit();
    await button("機能追加のお知らせの詳細").click();
    await expect(ui).toContainText("新しい検索機能");
    assert.equal(new URL(page.url()).searchParams.get("notificationId"), "N2");
    await fit();
    await button("編集する").click();
    await expect(ui.getByLabel("公開日時（日本時間）")).toHaveValue("2099-01-01T09:00");
    await expect(button("作成する")).toHaveCount(0);
    await fit();
    await go("user-list");
    await expect(button("佐藤花子を開く")).toBeVisible();
    await fit();
    await button("佐藤花子を開く").click();
    await expect(ui).toContainText("対象 u-002");
    await ui.getByLabel("操作者").selectOption("editor");
    await button("編集する").click();
    await expect(ui.getByLabel("対象ユーザーのロール", { exact: true })).toBeDisabled();
    await ui.getByLabel("氏名", { exact: true }).fill("未保存");
    await ui.getByLabel("操作者").selectOption("viewer");
    await expect(button("編集する")).toBeDisabled();
    await expect(ui).toContainText("佐藤花子");
    await expect(button("保存する")).toHaveCount(0);
    await fit();
    await go("notification-edit");
    await ui.getByLabel("日時を指定して公開").check();
    await expect(ui.getByLabel("公開日時（日本時間）")).toHaveValue("");
    await fit();
    console.log("Interactions passed", width);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(overflow, [], "Page overflow: " + JSON.stringify(overflow));
} finally {
  await browser.close();
}
