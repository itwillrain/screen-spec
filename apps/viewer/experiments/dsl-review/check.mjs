import { chromium, expect } from "@playwright/test";

export async function check(url) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const fetched = [];
    page.on("request", (request) => {
      if (request.url().endsWith(".json")) fetched.push(new URL(request.url()).pathname.split("/").pop());
    });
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

    const timeline = page.getByRole("region", { name: "操作履歴" });
    const comparison = timeline.locator(".comparison");
    const replay = async (count, partial = false) => {
      const before = page.url();
      await press(partial ? "ここまで再生" : "全手順を再生");
      await expect(timeline).toContainText(count + "手を再生し、すべての結果と表示値が一致");
      expect(page.url()).toBe(before);
    };
    const revision = page.getByRole("region", { name: "仕様変更の比較" });
    const compare = "変更前後で全手順を比較";
    const point = revision.locator(".point");
    await expect(button(compare)).toBeDisabled();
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
    const csv = "examples/yabane/screens/exchange.screen";
    const from = 'button applyButton "計画に反映" -> importCsv.apply(replaceExisting)';
    await visit("現在は idle", csv, from, true);
    expect(fetched).toEqual(["first.json"]);
    await press("Aを読込");
    await fact("状態", "reading");
    await press("Bを再読込");
    await fact("状態", "reading");
    await press("B成功（2件）");
    await fact("状態", "preview");
    await press("A失敗（遅延）");
    await status("Aの遅延失敗を拒否");
    await fact("状態", "preview");
    await fact("受信した候補数", "2件");
    await replay(4);
    await expect(timeline).toContainText("受理・要求 · 拒否");
    await press("計画に反映");
    await replay(5);
    await expect(timeline).toContainText("受理 updatePlan");
    await press(compare);
    await expect(revision).toContainText("表示値に差はありません");
    await press("初期状態に戻す");
    await fact("受信した候補数", "未観測");
    await expect(button("計画に反映")).toBeDisabled();
    await press("0件を受信");
    await expect(comparison).toContainText("未観測 → 0件");
    await visit("候補は0件", csv, from);
    await fact("受信した候補数", "0件");
    await expect(button("計画に反映")).toBeDisabled();
    const checkbox = page.getByRole("checkbox", { name: "既存の計画を入れ替える" });
    await expect(checkbox).toHaveCount(0);
    await press("2件を受信");
    await checkbox.check();
    const replaceDefinition = "既存の計画を入れ替えるの定義";
    await press(replaceDefinition);
    const direct = page.url();
    expect(new URL(direct).hash).toMatch(/^#csv\/[0-9a-f]{16}\/L\d+$/);
    // Exercise both clipboard paths without touching the user's clipboard.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value) => {
            document.body.dataset.copied = value;
          },
        },
      });
    });
    await press("定義のURLをコピー");
    await expect(page.locator("body")).toHaveAttribute("data-copied", direct);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    await press("定義のURLをコピー");
    await expect(page.getByRole("dialog")).toContainText("コピーできません");
    await page.goBack();
    await expect(button(replaceDefinition)).toBeFocused();
    await fact("受信した候補数", "2件");
    await page.goForward();
    await expect(page.getByRole("dialog")).toHaveAccessibleDescription(
      'checkbox replace "既存の計画を入れ替える" bind replaceExisting when importCsv.hasTasks',
    );
    await press("理由に戻る");
    await expect(button(replaceDefinition)).toBeFocused();
    await expect(page.getByRole("checkbox")).toBeChecked();

    await expect(comparison).toContainText("なし → あり");
    await press("前の手順");
    await expect(comparison).toContainText("2手目");
    await replay(2, true);
    await expect(page.getByRole("checkbox")).toBeChecked();
    await press("次の手順");
    await expect(comparison).toContainText("入替を選択");
    const fresh = await page.context().newPage();
    await fresh.goto(direct);
    await expect(fresh.getByRole("dialog")).toHaveAccessibleDescription(
      'checkbox replace "既存の計画を入れ替える" bind replaceExisting when importCsv.hasTasks',
    );
    await fresh.getByRole("button", { name: "例に戻る" }).click();
    await expect(fresh.getByRole("button", { name: "CSV取り込み" })).toBeFocused();
    await expect(fresh.getByRole("checkbox")).toHaveCount(0);
    await expect(fresh.getByRole("region", { name: "操作履歴" })).toContainText("0手");
    await expect(fresh.locator("dl")).toContainText("未観測");
    for (const [link, message] of [
      [direct.replace(/L\d+$/, "L999999"), "行が見つかりません"],
      [direct.replace(/#csv\/[^/]+/, "#csv/old"), "版が異なります"],
      [url + "#missing", "例が見つかりません"],
    ]) {
      await fresh.goto(link);
      await expect(fresh.getByRole("alert")).toContainText(message);
      await expect(fresh.getByRole("dialog")).toHaveCount(0);
    }
    await fresh.close();
    await press("0件を受信");
    await expect(checkbox).toHaveCount(0);
    await fact("入替", "なし");
    await press("2件を受信");
    await fact("受信した候補数", "2件");
    await noJump();
    await expect(checkbox).not.toBeChecked();
    await press("読込失敗");
    await expect(checkbox).toHaveCount(0);
    await visit("現在は failed", csv, from);
    await fact("受信した候補数", "未観測");
    await fact("状態", "failed");
    await press("取消後に成功応答");
    await status("遅延応答を拒否");
    await fact("状態", "idle");
    await fact("受信した候補数", "未観測");
    await expect(button("計画に反映")).toBeDisabled();
    await replay(7);
    await press(compare);
    await expect(revision).toContainText("最初の差分は1手目");
    await expect(point).toContainText("反映操作");
    await expect(point).toContainText("変更前 操作不可");
    await expect(point).toContainText("変更後 操作可能");
    await press("次の差分");
    await expect(point).toContainText("4手目");
    await expect(button("次の差分")).toBeDisabled();
    await press("前の差分");
    await expect(point).toContainText("1手目");
    await revision.getByText("変更した原文を確認").press("Enter");
    await expect(revision.locator("code").first()).toContainText("require hasTasks");
    await fits();
    await expect(comparison).toContainText("遅延応答を拒否");
    await fact("状態", "idle");
    for (const replace of [false, true]) {
      await press("初期状態に戻す");
      await expect(timeline).toContainText("0手");
      await press("2件を受信");
      if (replace) await page.getByRole("checkbox").check();
      await expect(button("計画に反映")).toBeEnabled();
      await press("計画に反映");
      await status('"replace":' + replace);
      await visit("現在は applied", csv, from);
      await replay(replace ? 3 : 2);
      await press(compare);
      await expect(revision).toContainText("表示値に差はありません");
      await expect(comparison).toContainText("操作可能 → 操作不可");
      await fact("状態", "applied");
      await fact("受信した候補数", "2件");
      await expect(button("計画に反映")).toBeDisabled();
    }
    await fits();
    await press("週別アサイン");
    await fact("表示値", "0%");
    await fact("下書き", "50%");
    await expect(button("0を入力")).toBeDisabled();
    await visit(
      "期間外",
      "examples/yabane/screens/weekly.screen",
      'number weeklyRate "稼働率" bind cell.override display cell.shown',
    );
    await press("計画に反映の定義");
    await expect(page.getByRole("dialog")).toHaveAccessibleDescription(
      'button applyButton "計画に反映" -> applyPlan',
    );
    await page.keyboard.press("Escape");
    await expect(button("計画に反映の定義")).toBeFocused();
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
    await expect(comparison).toContainText("0% → 空欄");
    await expect(comparison).toContainText("0% → 80%");
    await expect(comparison).not.toContainText("別の行");
    await press("1. 期間内に戻す");
    await replay(1, true);
    await fact("下書き", "空欄");
    await replay(3);
    await press(compare);
    await expect(point).toContainText("初期状態");
    await expect(point).toContainText("b / w1 表示値");
    await expect(point).toContainText("変更後 70%");
    for (let i = 0; i < 3; i++) await press("次の差分");
    await expect(point).toContainText("3手目");
    await expect(point).toContainText("変更前 空欄");
    await expect(point).toContainText("変更後 80%");
    await expect(point).not.toContainText("実効値");
    await fact("下書き", "空欄");
    await press("50を入力");
    await expect(point).toHaveCount(0);
    await expect(revision).not.toContainText("最初の差分");
    await expect(timeline).not.toContainText("一致しました");
    await fact("下書き", "50%");
    await fact("b / w1 実効値", "70%");
    await expect(button("計画に反映")).toBeDisabled();
    await press("初期状態に戻す");
    const run = async (...commands) => {
      for (const command of commands) await press(command);
    };
    await run("期間内に戻す", "試算を要求", "試算を要求", "試算成功");
    await status("試算の古い応答を拒否");
    await expect(button("計画に反映")).toBeDisabled();
    await press("試算失敗");
    await expect(button("計画に反映")).toBeDisabled();
    await run("試算を要求", "0を入力", "試算成功");
    await status("試算の古い応答を拒否");
    await run("試算を要求", "試算成功", "計画に反映", "b / w1 50を入力", "反映成功");
    await status("反映の古い応答を拒否");
    await fact("状態", "editing");
    await fact("反映済み", "50%");
    await fact("b / w1 反映済み", "空欄");
    await expect(button("計画に反映")).toBeDisabled();
    await run("試算を要求", "試算成功", "計画に反映", "反映失敗");
    await fact("状態", "editing");
    await fact("反映済み", "50%");
    await fact("b / w1 反映済み", "空欄");
    await press("計画に反映");
    await expect(button("計画に反映")).toBeDisabled();
    await press("反映成功");
    await fact("状態", "applied");
    await fact("反映済み", "0%");
    await fact("b / w1 反映済み", "50%");
    await expect(button("計画に反映")).toHaveCount(0);
    await expect(button("0を入力")).toHaveCount(0);
    await replay(19);
    await press(compare);
    await expect(point).toContainText("初期状態");
    await fact("状態", "applied");
    await fits();
    await press("商品一覧");
    await noJump();
    await press("商品 a に3を入力");
    await status("変更を拒否");
    await expect(comparison).toContainText("表示値の変化なし");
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
    await replay(3);
    await press("1. 商品 a に3を入力");
    await expect(comparison).toContainText("変更を拒否");
    await press("次の手順");
    await expect(comparison).toContainText("商品 b の数量");
    await expect(comparison).toContainText("1 → 3");
    await fact("選択した商品", "b");
    for (let i = 0; i < 6; i++) await press("商品 b を選択");
    await press("最初の手順");
    await expect(comparison).toContainText("変更を拒否");
    await press("最後の手順");
    await replay(9);
    await press(compare);
    await expect(point).toContainText("変更前 商品 a の変更を拒否");
    await expect(point).toContainText("変更後 商品 a の数量を変更");
    await expect(point).toContainText("商品 a の数量");
    await expect(page.getByText("商品 a 数量 1", { exact: true })).toBeVisible();
    await fact("選択した商品", "b");
    await press("次の差分");
    await expect(point).toContainText("2手目");
    await expect(point).not.toContainText("操作結果");
    await expect(timeline.getByRole("list", { name: "記録した操作" }).getByRole("button")).toHaveCount(7);
    await page.getByText("コンパイル元を確認").press("Enter");
    await expect(page.locator("pre").first()).toContainText("screen Catalog");
    await page.getByText("コンパイル結果を確認").press("Enter");
    await expect(page.locator("pre").last()).toContainText('"version": 1');
    await fits();
    await press("CSV取り込み");
    await fact("受信した候補数", "未観測");
    await expect(timeline).toContainText("0手");
    const loaded = fetched.length;
    await press("商品一覧");
    await fact("選択した商品", "未選択");
    await press("週別アサイン");
    await fact("表示値", "0%");
    expect(fetched).toHaveLength(loaded);
    expect(errors).toEqual([]);
    console.log("PASS: composition-v1 CSV + weekly, screen v1");
  } finally {
    await browser.close();
  }
}

export async function checkDiagnostic(url) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
    expect(new URL(url).pathname).toBe("/screen-spec/viewer/dsl/");
    let attempt = 0;
    await page.route("**/catalog.json", async (route) => {
      attempt++;
      if (attempt === 1) await route.fulfill({ status: 503 });
      else if (attempt === 2) await route.fulfill({ json: { id: "weekly" } });
      else await route.continue();
    });
    await page.goto(url + "#catalog");
    const retry = page.getByRole("button", { name: "再試行" });
    await retry.click();
    await retry.click();
    await expect(page.locator("aside")).toContainText("定義エラー");
    expect(attempt).toBe(3);
    await expect(page.getByText("コンパイル結果を確認")).toHaveCount(0);
    await page.getByRole("button", { name: "DSLの定義へ" }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName("broken.screen ・ 1行目");
    await expect(page.getByRole("dialog")).toHaveAccessibleDescription("broken");
    await page.reload();
    await expect(page.getByRole("dialog")).toHaveAccessibleDescription("broken");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "CSV取り込み" }).click();
    const weekly = page.getByRole("button", { name: "週別アサイン" });
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(
      "**/weekly.json",
      async (route) => {
        await pending;
        await route.continue();
      },
      { times: 1 },
    );
    const requested = page.waitForRequest("**/weekly.json");
    await weekly.click();
    await requested;
    await page.getByRole("button", { name: "CSV取り込み" }).click();
    release();
    await page.getByRole("button", { name: "2件を受信" }).click();
    await expect(page.getByRole("button", { name: "計画に反映", exact: true })).toBeEnabled();
    const compare = page.getByRole("button", { name: "変更前後で全手順を比較" });
    await compare.click();
    await expect(page.getByText(/表示値に差はありません/)).toBeVisible();
    for (const name of ["初期状態に戻す", "Aを読込", "Bを再読込", "B成功（2件）"])
      await page.getByRole("button", { name, exact: true }).click();
    await compare.click();
    await expect(page.getByText(/変更後の共通Runtimeで再生できません/)).toBeVisible();
    await expect(page.getByRole("button", { name: "計画に反映", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "週別アサイン" }).click();
    await expect(page.getByRole("alert")).toContainText("変更後の定義エラー");
    await expect(compare).toHaveCount(0);
    await page.getByRole("button", { name: "期間内に戻す" }).click();
    await expect(page.getByRole("button", { name: "0を入力", exact: true })).toBeEnabled();
    console.log("PASS: compiler diagnostic and partial review");
  } finally {
    await browser.close();
  }
}
