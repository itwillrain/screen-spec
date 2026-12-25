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

    await fact("受信した候補数", "未観測");
    await expect(button("反映を試す")).toBeDisabled();
    await press("0件を受信");
    await fact("受信した候補数", "0件");
    await expect(button("反映を試す")).toBeDisabled();
    await press("2件を受信");
    await fact("受信した候補数", "2件");
    await press("読込失敗");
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
      await fact("状態", "applied");
      await fact("受信した候補数", "2件");
      await expect(button("反映を試す")).toBeDisabled();
    }
    await fits();
    await press("週別アサイン");
    await fact("表示値", "0%");
    await fact("下書き", "50%");
    await expect(button("0を入力")).toBeDisabled();
    await press("期間内に戻す");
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
    await press("商品 a に3を入力");
    await status("変更を拒否");
    await press("商品 b に3を入力");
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
