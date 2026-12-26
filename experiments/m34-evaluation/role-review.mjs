import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createCompiledRuntime } from "../../packages/core/src/compiled-runtime.ts";

const root = new URL(process.argv[2]);
const list = "Role一覧画面";
const detail = "Role詳細画面";
const edges = [
  [list, "openRole", detail],
  [detail, "back", list],
  [detail, "showUsers", "ユーザー一覧画面"],
];
const roles = [
  { id: "R1", name: "未割当", description: "利用者なし", userCount: 0, permissionCount: 0 },
  { id: "R2", name: "確認者", description: "ユーザー情報の参照", userCount: 1, permissionCount: 1 },
];

function request(output, api, arg) {
  assert.equal(output.length, 1);
  assert.equal(output[0].api, api);
  assert.deepEqual(output[0].args, [arg]);
  return output[0].id;
}

// Use the published IR to challenge response IDs that the UI cannot select.
function runtime(listIr, detailIr) {
  const rt = createCompiledRuntime(listIr, { roleRows: roles });
  rt.send("loadedButton");
  const limit = "あ".repeat(50);
  rt.send("keyword", { value: limit + "あ" });
  assert.equal(rt.send("searchButton"), false);
  rt.send("keyword", { value: limit });
  request(rt.send("searchButton"), "Permissions.listRoles", limit);
  for (const row of roles) {
    const sorted = createCompiledRuntime(listIr, { roleRows: roles });
    sorted.send("loadedButton");
    const id = request(sorted.send("sortButton"), "Permissions.listRoles", "");
    sorted.reply(id, { kind: "success", result: { data: [...roles].reverse(), total: 2 } });
    sorted.send("loadedButton");
    assert.deepEqual(sorted.send("row.open", { key: [row.id] }), []);
    const roleId = sorted.snapshot().data.selectedId;
    assert.equal(roleId, row.id);
    for (const data of roles) {
      const item = createCompiledRuntime(detailIr, { roleId, permissionRows: [] });
      const token = request(item.send("fetchButton"), "Permissions.getRoleById", row.id);
      const permissions = data.permissionCount
        ? [{ id: "P1", resource: "users", action: "read", effect: "allow" }]
        : [];
      item.reply(token, { kind: "success", result: { data, permissions } });
      const same = row.id === data.id;
      assert.equal(item.send("loadedButton") !== false, same);
      assert.equal(item.read("name"), same ? row.name : undefined);
      assert.equal(item.send("showUsersButton") !== false, same && row.userCount > 0);
      if (!same) console.log("Wrong response hidden", roleId, "stored ID:", item.snapshot().data.receivedId);
    }
  }
}

async function defaultExample(page) {
  const summary = page.getByRole("region", { name: "Roleの概要" });
  await expect(summary.getByRole("heading")).toHaveText("確認者");
  await expect(summary).toContainText("Role ID未指定");
  await expect(summary).toContainText("既定の模擬例（R2）");
  assert.equal(new URL(page.url()).searchParams.get("roleId"), null);
}

async function graph(page) {
  const image = page.getByRole("img", { name: "画面間遷移図" });
  await expect(image.locator("g.edgeLabel").filter({ hasText: "openRole" })).toBeVisible();
  // Mermaid node numbers depend on the directory order.
  const actual = await image.evaluate((svg) => {
    const names = new Map(
      [...svg.querySelectorAll("g.node")].map((n) => [
        n.id.match(/flowchart-(s\d+)-/)[1],
        n.textContent.trim(),
      ]),
    );
    return [...svg.querySelectorAll("g.edgeLabel")].map((e) => {
      const key = e.querySelector("[data-id]").dataset.id;
      const [, from, to] = key.split("_");
      if (!svg.querySelector('path[id$="-' + key + '"]')) throw Error("Missing edge " + key);
      return [names.get(from), e.textContent.trim(), names.get(to)];
    });
  });
  assert.deepEqual(actual.filter(([from]) => from === list || from === detail).sort(), [...edges].sort());
  const links = page.getByRole("list", { name: "画面間遷移の一覧" });
  const labels = await links
    .locator("button")
    .evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
  assert.deepEqual(
    labels.filter((s) => s.startsWith(list + "から") || s.startsWith(detail + "から")).sort(),
    edges.map(([from, event, to]) => from + "から " + event + " で " + to + "へ").sort(),
  );
  await links.getByRole("button", { name: /から openRole / }).click();
  await defaultExample(page);
  console.log("Graph shortcut", page.url(), await page.locator("main h2").first().innerText());
}

async function review(page, width) {
  const go = (query) => page.goto(new URL("?screen=" + query, root).href);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const search = page.getByRole("region", { name: "Roleの検索" });
  const input = search.getByRole("textbox", { name: "Role名" });
  const summary = page.getByRole("region", { name: "Roleの概要" });
  const users = "このRoleのユーザーを見る";
  const fits = async () =>
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Page overflow at " + width,
    );
  const rows = search.getByRole("listitem").getByRole("button");
  const order = (items) => expect(rows).toHaveText(items.map((row) => row.name + "の詳細"));
  const reversed = [...roles].reverse();
  await go("role-list");
  await order(roles);
  await input.fill("あ".repeat(51));
  await button("検索する").click();
  await expect(search.getByRole("alert")).toHaveText("Role名は50文字以内で入力してください。");
  await order(roles);
  await input.fill("あ".repeat(50));
  await button("検索する").click();
  await expect(search.getByRole("status")).toContainText("該当なし");
  await expect(search.getByRole("status")).toContainText("初期状態に戻す");
  await expect(input).toBeDisabled();
  await expect(rows).toHaveCount(0);
  await expect(button("検索する")).toBeDisabled();
  await expect(button("並べ替え")).toBeDisabled();
  await fits();
  await button("検索をやり直す").press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await order(roles);
  await input.fill("確認者");
  await input.press("Enter");
  await order([roles[1]]);
  await button("初期状態に戻す").click();
  await expect(input).toHaveValue("");
  await order(roles);
  await button("並べ替え").click();
  await order(reversed);
  for (const row of reversed) {
    await button(row.name + "の詳細").click();
    await expect(summary.getByRole("heading")).toHaveText(row.name);
    assert.equal(new URL(page.url()).searchParams.get("roleId"), row.id);
    await expect(summary).toContainText("Role ID指定（" + row.id + "）");
    await expect(summary).not.toContainText("既定の模擬例");
    await fits();
    await expect(summary).toContainText(row.description);
    await expect(summary).toContainText(
      "利用者 " + row.userCount + "人 · Permission " + row.permissionCount + "件",
    );
    await expect(summary.getByText("users / read / allow")).toHaveCount(row.permissionCount);
    await expect(button(users)).toHaveCount(row.userCount);
    if (row.userCount) {
      await button(users).click();
      await expect(summary.getByRole("status")).toContainText("対応は未定");
      const target = summary.getByRole("link", { name: "絞り込まずにユーザー一覧を開く" });
      await expect(target).toHaveAttribute("href", "?screen=user-list");
      await fits();
    }
    await button("一覧へ戻る").click();
    await order(reversed);
    await button(row.name + "の詳細").press("Enter");
    await expect(summary.getByRole("heading")).toHaveText(row.name);
    await page.goBack();
    await order(reversed);
    await fits();
  }
  await button("初期状態に戻す").click();
  await order(roles);
  await go("role-detail");
  await defaultExample(page);
  await fits();
  if (width === 1280) {
    await go("role-detail&roleId=R2");
    await expect(summary).toContainText("Role ID指定（R2）");
    await expect(summary).not.toContainText("既定の模擬例");
    await button(users).click();
    await summary.getByRole("link", { name: "絞り込まずにユーザー一覧を開く" }).click();
    await expect(page.locator("main")).toContainText("ユーザー一覧画面");
    assert.equal(new URL(page.url()).search, "?screen=user-list");
  }
  for (const invalid of ["unknown", ""]) {
    await go("role-detail&roleId=" + invalid);
    await expect(page.getByRole("alert").filter({ hasText: "指定されたRole" })).toBeVisible();
    await expect(summary).toHaveCount(0);
    await expect(button(users)).toHaveCount(0);
    await fits();
    await page.getByRole("link", { name: "一覧へ戻る" }).click();
    await order(roles);
  }
  console.log("PASS Role search, sorted rows, details and unknown ID", width);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const load = async (id) => {
    const response = await page.request.get(new URL("specs/dsl/" + id + ".json", root).href);
    assert.ok(response.ok());
    const data = await response.json();
    assert.equal(data.id, id);
    console.log(id, data.revision);
    return data.ir;
  };
  runtime(await load("role-list"), await load("role-detail"));
  await page.goto(root.href);
  await graph(page);
  await page.goto(new URL("?screen=role-list&tab=fields&field=keyword", root).href);
  await expect(page.locator("main")).toContainText(/maxLength\s*50.*Role名は50文字以内/s);
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await review(page, width);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
