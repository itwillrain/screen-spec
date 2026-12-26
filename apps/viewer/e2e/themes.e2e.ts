import { expect, test } from "@playwright/test";

test("配色を保持し、システム設定ではOSの変更に追従する", async ({ page }) => {
  await page.goto("/?screen=yabane-exchange");
  await page.getByText("表示設定", { exact: true }).click();
  const theme = page.locator(".theme-control select");
  const body = page.locator("body");
  const latte = "rgb(239, 241, 245)";
  const mocha = "rgb(30, 30, 46)";
  for (const [value, background] of [
    ["light", latte],
    ["dark", mocha],
    ["dracula", "rgb(40, 42, 54)"],
    ["monokai", "rgb(39, 40, 34)"],
  ] as const) {
    await theme.selectOption(value);
    await expect(body).toHaveCSS("background-color", background);
    await expect(page.getByRole("button", { name: "Aを読込" })).toBeVisible();
  }
  await page.reload();
  await page.getByText("表示設定", { exact: true }).click();
  await expect(theme).toHaveValue("monokai");
  await theme.selectOption("system");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(body).toHaveCSS("background-color", mocha);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(body).toHaveCSS("background-color", latte);
});
