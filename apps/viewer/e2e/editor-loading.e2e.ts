import { editableUserExample } from "./compatibility";
import { expect, test } from "@playwright/test";

// Production preview emits a hashed file, Vite dev serves the module itself.
const editor = /\/ScreenEditor(?:-[\w-]+\.js|\.tsx)(?:\?.*)?$/;

test("通常の閲覧中は編集コードを取得せず、編集を開いたときだけ読み込む", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (editor.test(request.url())) requests.push(request.url());
  });
  await editableUserExample(page);
  await page.goto("/?screen=user-list");
  const edit = page.getByRole("button", { name: "編集", exact: true });
  await expect(edit).toBeVisible();
  expect(requests).toHaveLength(0);
  await edit.press("Enter");
  await expect(page.getByText("screen-spec editor")).toBeVisible();
  expect(requests).toHaveLength(1);
  await page.goBack();
  await expect(edit).toBeVisible();
  await page.goForward();
  await expect(page.getByText("screen-spec editor")).toBeVisible();
  expect(requests).toHaveLength(1);
});

test("編集への直接リンクで読込に失敗したら閲覧に戻れる", async ({ page }) => {
  await page.route(editor, (route) => route.abort());
  await editableUserExample(page);
  await page.goto("/?screen=user-list&mode=edit");
  const error = page.getByRole("alert");
  await expect(error).toContainText("編集画面を読み込めませんでした");
  await error.getByRole("button", { name: "Viewerへ戻る" }).press("Enter");
  await expect(page).not.toHaveURL(/mode=edit/);
  await expect(page.getByRole("heading", { level: 1, name: "ユーザー一覧画面" })).toBeVisible();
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
