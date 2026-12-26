import { expect, test } from "@playwright/test";

// Production preview emits a hashed file, Vite dev serves the module itself.
const editor = /\/ScreenEditor(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/;

test("旧画面の一覧は取得前に拒否する", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("old.screen.yaml")) requests.push(r.url());
  });
  await page.route("**/specs/manifest.json", (route) => route.fulfill({ json: ["old.screen.yaml"] }));
  await page.goto("/");
  await expect(page.getByText(/画面一覧には .view.json/)).toBeVisible();
  expect(requests).toHaveLength(0);
});

test("生成されたユーザー画面の編集リンクはDSL原本を案内し編集コードを取得しない", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (editor.test(r.url())) requests.push(r.url());
  });
  await page.goto("/?screen=user-list&mode=edit");
  await expect(page.locator(".dsl-review")).toContainText("読み取り専用");
  await expect(page.locator(".dsl-review pre")).toContainText("screen UserList");
  expect(requests).toHaveLength(0);
});
