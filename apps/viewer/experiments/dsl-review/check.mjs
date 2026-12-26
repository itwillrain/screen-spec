import { chromium, expect } from "@playwright/test";

export async function check(url) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const press = (name) => button(name).press("Enter");
    const fact = (name, value) =>
      expect(
        page
          .locator("dl div")
          .filter({ has: page.getByText(name, { exact: true }) })
          .locator("dd"),
      ).toHaveText(value);
    const status = (value) => expect(page.getByRole("status")).toContainText(value);
    const fits = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    const jump = "DSLの定義へ";
    const noJump = () => expect(button(jump)).toHaveCount(0);
    const visit = async (reason, path, declaration, escape = false) => {
      await expect(page.locator("aside strong")).toContainText(reason);
      await press(jump);
      const dialog = page.getByRole("dialog");
      const lines = page.locator("details pre").first();
      const source = (await lines.textContent()).split(/\r?\n/);
      const line = source.findIndex((text) => text.trim() === declaration) + 1;
      expect(line).toBeGreaterThan(0);
      await expect(dialog).toHaveAccessibleName(path + " ・ " + line + "行目");
      await expect(dialog).toHaveAccessibleDescription(declaration);
      const target = dialog.locator("li").nth(line - 1);
      await expect(target).toHaveAttribute("id", "definition");
      await expect(target).toBeInViewport({ ratio: 0.95 });
      expect(await dialog.locator("ol").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      if (escape) await page.keyboard.press("Escape");
      else await press("理由に戻る");
      await expect(dialog).toHaveCount(0);
      await expect(button(jump)).toBeFocused();
    };
    const csv = "examples/yabane/exchange.screen";
    const from = "input apply from preview -> applied";
    await visit("現在は idle", csv, from, true);
    await fact("受信した候補数", "未観測");
    await expect(button("反映を試す")).toBeDisabled();
    await press("0件を受信");
    await visit("候補が0件", csv, "when count > 0");
    await fact("受信した候補数", "0件");
    await expect(button("反映を試す")).toBeDisabled();
    await press("2件を受信");
    await fact("受信した候補数", "2件");
    await noJump();
    await press("読込失敗");
    await visit("現在は failed", csv, from);
    await fact("受信した候補数", "未観測");
    await fact("状態", "failed");
    await press("取消後に成功応答");
    await status("遅延応答を拒否");
    await fact("状態", "idle");
    await fact("受信した候補数", "未観測");
    await expect(button("反映を試す")).toBeDisabled();
    for (const replace of [false, true]) {
      await press("初期状態に戻す");
      await press("2件を受信");
      if (replace) await page.getByRole("checkbox").check();
      await expect(button("反映を試す")).toBeEnabled();
      await press("反映を試す");
      await status('"replace":' + replace);
      await visit("現在は applied", csv, from);
      await fact("状態", "applied");
      await fact("受信した候補数", "2件");
      await expect(button("反映を試す")).toBeDisabled();
    }
    await fits();
    await press("週別アサイン");
    await fact("表示値", "0%");
    await fact("下書き", "50%");
    await expect(button("0を入力")).toBeDisabled();
    await visit("期間外", "examples/yabane/weekly.screen", "editable inPeriod");
    await fact("下書き", "50%");
    await press("期間内に戻す");
    await noJump();
    await fact("表示値", "50%");
    await press("0を入力");
    await fact("表示値", "0%");
    await fact("下書き", "0%");
    await fact("実効値", "0%");
    await press("空欄に戻す");
    await fact("表示値", "空欄");
    await fact("下書き", "空欄");
    await fact("実効値", "80%");
    await fact("別の行 b / w1", "70%");
    await fits();
    await press("商品一覧");
    await noJump();
    await press("商品 a に3を入力");
    await status("変更を拒否");
    await visit(
      "定義範囲は1〜2",
      "experiments/ir-verification/catalog.screen",
      'number quantity "数量" bind product.quantity { range 1..product.limit }',
      true,
    );
    await press("商品 b に3を入力");
    await noJump();
    await expect(page.getByText("商品 a 数量 1", { exact: true })).toBeVisible();
    await expect(page.getByText("商品 b 数量 3", { exact: true })).toBeVisible();
    await press("商品 b を選択");
    await fact("選択した商品", "b");
    await page.getByText("コンパイル元を確認").press("Enter");
    await expect(page.locator("pre").first()).toContainText("screen Catalog");
    await page.getByText("コンパイル結果を確認").press("Enter");
    await expect(page.locator("pre").last()).toContainText('"version": 1');
    await fits();
    await press("CSV取り込み");
    await fact("受信した候補数", "未観測");
    expect(errors).toEqual([]);
    console.log("PASS: flow-v1, array-v1, screen v1");
  } finally {
    await browser.close();
  }
}
