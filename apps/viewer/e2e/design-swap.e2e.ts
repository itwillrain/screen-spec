import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { createServer } from "vite";

test("インスペクター単体の差し替えで判定と操作を変えない", async ({ page }, testInfo) => {
  test.setTimeout(60000);
  const server = await createServer({
    root: resolve("apps/viewer"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "test-design",
        transformIndexHtml: {
          order: "pre",
          handler(html) {
            return html.replace("/src/main.tsx", "/e2e/design-example.tsx");
          },
        },
      },
    ],
  });
  try {
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    await page.setViewportSize({ width: 1363, height: 936 });
    async function review(root: string, compact: boolean) {
      await page.goto(root + "?screen=notification-edit");
      await page.getByLabel("日時を指定して公開").check();
      const title = page.getByRole("textbox", { name: "タイトル", exact: true });
      await title.fill("検証用タイトル");
      await page.locator("#date-origin").click();
      const pane = page.getByRole("region", { name: "公開日時の項目定義" });
      const evidence = pane.getByRole("region", { name: "操作時の入力条件" });
      await expect(evidence.locator("dt")).toHaveCount(4);
      await expect(pane).toContainText("deliveryTiming");
      await expect(pane).toContainText("minDate");
      await expect(pane).toContainText("updateNotification");
      await expect(page.getByTestId("compact-inspector")).toHaveCount(compact ? 1 : 0);
      await page.screenshot({ path: testInfo.outputPath(compact ? "compact.png" : "standard.png") });
      await page.locator(".viewer-settings summary").click();
      await page.locator(".theme-control select").selectOption("monokai");
      await expect(page.getByTestId("compact-inspector")).toHaveCount(compact ? 1 : 0);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "monokai");
      const values = await evidence.innerText();
      await page.locator("#date-close").press("Escape");
      await expect(page.locator("#date-origin")).toBeFocused();
      await expect(title).toHaveValue("検証用タイトル");
      await expect(page.getByLabel("日時を指定して公開")).toBeChecked();
      await page.goto(root + "?screen=user-edit");
      await page.getByLabel("操作者").selectOption("viewer");
      await page.getByRole("button", { name: "設計詳細を開く" }).click();
      await page.getByRole("button", { name: "DSLで操作を確認" }).click();
      await expect(page.getByLabel("操作者")).toHaveValue("viewer");
      await expect(page.getByRole("button", { name: "編集する" })).toBeDisabled();
      return values;
    }
    const standard = await review("/", false);
    expect(await review(base, true)).toBe(standard);
  } finally {
    await server.close();
  }
});
