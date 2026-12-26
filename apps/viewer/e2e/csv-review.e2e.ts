import { expect, test, type Page } from "@playwright/test";
const csv = "/?screen=yabane-exchange";
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).press("Enter");
for (const order of ["待機中", "成功後", "失敗"]) {
  test("遅延応答 " + order + " でもBを反映し再生できる", async ({ page }) => {
    await page.goto(csv);
    const act = (name: string) => press(page, name);
    await act("2件を受信");
    await page.getByRole("checkbox").check();
    await act("Aを読込");
    await expect(page.locator(".dsl-review dl")).toContainText("入替なし");
    await act("Bを再読込");
    if (order === "待機中") {
      await act("A成功（遅延）");
      await expect(page.locator(".timeline")).toContainText("Aの遅延成功を拒否");
      await expect(page.locator(".dsl-review dl")).toContainText("採用候補未観測");
      await expect(page.getByRole("button", { name: "計画に反映", exact: true })).toBeDisabled();
    }
    await act("B成功（2件）");
    if (order !== "待機中") await act(order === "失敗" ? "A失敗（遅延）" : "A成功（遅延）");
    if (order !== "待機中")
      await expect(page.locator(".timeline")).toContainText(
        order === "失敗" ? "Aの遅延失敗を拒否" : "Aの遅延成功を拒否",
      );
    await expect(page.locator(".dsl-review dl")).toContainText("採用候補B");
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    await act("計画に反映");
    await expect(page.locator(".timeline")).toContainText('updatePlan {"candidate":"fresh","replace":false}');
    await expect(page.getByRole("button", { name: "計画に反映", exact: true })).toBeDisabled();
    await act("全手順を再生");
    await expect(page.locator(".timeline")).toContainText("7手を再生し、すべて");
    await act("この手順の定義へ");
    await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/input apply/);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "この手順の定義へ" })).toBeFocused();
    await expect(page.locator(".timeline")).toContainText("7手を再生");
  });
}
test("再読込時の解除漏れと文言だけの変更を同じ入力で比較", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto(csv);
  await press(page, "2件を受信");
  await page.getByRole("checkbox").check();
  for (const action of ["Aを読込", "Bを再読込", "B成功（2件）", "A成功（遅延）", "計画に反映"])
    await press(page, action);
  const select = page.getByLabel("比較する変更");
  await select.selectOption({ index: 1 });
  await press(page, "変更前後で全手順を比較");
  await expect(page.locator(".revision")).toContainText("最初の差分は3手目");
  await expect(page.locator(".point")).toContainText("入替");
  await press(page, "最後の差分");
  await expect(page.locator(".point")).toContainText('"replace":true');
  await expect(page.locator(".point")).toContainText('"replace":false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await select.selectOption({ index: 2 });
  await expect(page.locator(".point")).toHaveCount(0);
  await press(page, "変更前後で全手順を比較");
  await expect(page.locator(".revision")).toContainText("表示値に差はありません");
});

test("検索から検証・再生・定義を往復し共有先には結果を残さない", async ({ page, context }) => {
  await page.goto("/");
  const search = page.getByRole("searchbox", { name: "画面を検索" });
  await search.fill("存在しない画面");
  await press(page, "画面検索を解除");
  await search.fill("CSV取り込み");
  await search.press("Enter");
  await expect(page).toHaveURL(/screen=yabane-exchange/);
  await press(page, "2件を受信");
  await press(page, "全手順を再生");
  await page.getByText("反映条件を検証", { exact: true }).press("Enter");
  const check = page.getByRole("region", { name: "反映条件の検証" });
  const select = check.getByLabel("観測条件");
  for (const [index, expected] of ["操作不可 4", "操作可能 2", "判定不能 1", "打ち切り"].entries()) {
    await select.selectOption({ index });
    await press(page, "条件を検証");
    await expect(check).toContainText(expected);
  }
  await expect(check).toContainText("1 / 4");
  await press(page, "この手順の定義へ");
  await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/outcome success/);
  const link = page.url();
  expect(link).toMatch(/\?screen=yabane-exchange#csv\/[0-9a-f]{16}\/L\d+$/);
  await page.goBack();
  await expect(page.getByRole("button", { name: "この手順の定義へ" })).toBeFocused();
  await expect(search).toHaveValue("CSV取り込み");
  await expect(check).toContainText("打ち切り");
  await expect(page.locator(".timeline")).toContainText("1手を再生");
  const fresh = await context.newPage();
  await fresh.goto(link);
  await expect(fresh.getByRole("dialog")).toHaveAccessibleDescription(/outcome success/);
  await fresh.keyboard.press("Escape");
  await expect(fresh.locator(".timeline")).toContainText("0手");
  await fresh.close();
  await search.fill("user-list");
  await search.press("Enter");
  await expect(page).toHaveURL(/screen=user-list/);
  await page.goBack();
  await expect(page.locator(".timeline")).toContainText("1手を再生");
  await expect(check).toContainText("打ち切り");
  await expect(search).toBeFocused();
  await press(page, "初期状態に戻す");
  await expect(page.locator(".timeline")).toContainText("0手");
});
test("拒否した再読込は指定を保持し、Bの受理後は再選択できる", async ({ page }) => {
  await page.goto(csv);
  await press(page, "2件を受信");
  await page.getByRole("checkbox").check();
  await press(page, "候補確認中に再読込");
  await expect(page.locator(".timeline")).toContainText("再読込を拒否");
  await expect(page.getByRole("checkbox")).toBeChecked();
  await press(page, "計画に反映");
  await expect(page.locator(".timeline")).toContainText('{"candidate":"sample","replace":true}');
  await press(page, "初期状態に戻す");
  for (const action of ["Aを読込", "Bを再読込", "B成功（2件）"]) await press(page, action);
  await page.getByRole("checkbox").check();
  await press(page, "A成功（遅延）");
  await press(page, "計画に反映");
  await expect(page.locator(".timeline")).toContainText('{"candidate":"fresh","replace":true}');
});

test("0件と未観測を区別し、条件変更後の比較と検証を取り違えない", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto(csv);
  await expect(page.locator(".dsl-review aside")).toContainText("未観測");
  await press(page, "0件を受信");
  await expect(page.locator(".dsl-review aside")).toContainText("候補は0件");
  await press(page, "反映条件の定義へ");
  await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/input apply/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "反映条件の定義へ" })).toBeFocused();
  await press(page, "変更前後で全手順を比較");
  await expect(page.locator(".point")).toContainText("1手目");
  await page.getByText("反映条件を検証", { exact: true }).press("Enter");
  await press(page, "条件を検証");
  await expect(page.getByText("全件操作不可")).toBeVisible();
  await page.getByLabel("観測条件").selectOption({ index: 2 });
  await expect(page.getByText("全件操作不可")).toHaveCount(0);
  await press(page, "条件を検証");
  await expect(page.getByText(/観測値が不足/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await press(page, "2件を受信");
  await expect(page.locator(".point")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".timeline")).toContainText("0手");
});

test("検証パネルは開いたときに生成し、閉じても判定結果を保持する", async ({ page }) => {
  await page.goto(csv);
  const toggle = page.getByText("反映条件を検証", { exact: true });
  const panel = page.locator('section[aria-label="反映条件の検証"]');
  await expect(toggle).toBeVisible();
  await expect(panel).toHaveCount(0);
  await toggle.click();
  await press(page, "条件を検証");
  await expect(panel).toContainText("全件操作不可");
  await toggle.click();
  await expect(panel).toHaveCount(0);
  await toggle.click();
  await expect(panel).toContainText("全件操作不可");
});

for (const width of [320, 375, 1280]) {
  test("受信から再生、前進Tabで選択手順の定義を開いて戻る " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(csv);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const source = button("この手順の定義へ");
    async function replay(count: number, definition: RegExp, partial = false) {
      const action = button(partial ? "ここまで再生" : "全手順を再生");
      if (count === 1) {
        await expect(action).toBeFocused();
        await page.keyboard.press("Enter");
      } else await action.press("Enter");
      await expect(page.locator(".timeline")).toContainText(count + "手を再生し、すべて");
      await expect(action).toBeFocused();
      await page.keyboard.press("Tab");
      if (partial) {
        await expect(button("全手順を再生")).toBeFocused();
        await page.keyboard.press("Tab");
      }
      await expect(source).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toHaveAccessibleDescription(definition);
      await page.goBack();
      await expect(source).toBeFocused();
      await expect(page.locator(".timeline")).toContainText(count + "手を再生し、すべて");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await press(page, "2件を受信");
    await expect(button("2件を受信")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(button("再生ボタンへ")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(".timeline")).not.toContainText("1手を再生し");
    await replay(1, /outcome success/);
    await page.getByRole("checkbox").check();
    for (const name of ["Aを読込", "Bを再読込", "B成功（2件）", "A成功（遅延）", "計画に反映"])
      await press(page, name);
    await replay(7, /input apply/);
    await page.locator(".timeline ol button").nth(2).press("Enter");
    await replay(3, /input read/, true);
  });
}

test("0件受信から再生ボタンへ移動し初期化すると移動先を外す", async ({ page }) => {
  await page.goto(csv);
  const jump = page.getByRole("button", { name: "再生ボタンへ" });
  await expect(page.locator(".timeline")).toContainText("0手");
  await expect(jump).toHaveCount(0);
  await press(page, "0件を受信");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(jump).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "全手順を再生" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".timeline")).toContainText("1手を再生し、すべて");
  await press(page, "初期状態に戻す");
  await expect(jump).toHaveCount(0);
});
