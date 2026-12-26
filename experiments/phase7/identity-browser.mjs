import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? (process.env.GITHUB_ACTIONS ? "/usr/bin/google-chrome" : undefined),
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const list = "/users?q=Person&page=2&sort=desc";
  const origin = "https://example.test";
  let actor = "editor",
    status = 403;
  const reads = [],
    writes = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === "/actor") return route.fulfill({ json: { actor } });
    if (pathname.startsWith("/api/users/")) {
      const id = pathname.split("/").at(-1);
      if (request.method() === "GET") {
        reads.push(id);
        return route.fulfill({
          json: { id, role: "admin", name: "Person " + id, email: id + "@example.test" },
        });
      }
      assert.equal(request.method(), "PUT");
      writes.push([id, request.postDataJSON()]);
      return route.fulfill({ status, json: { id } });
    }
    if (pathname.endsWith(".mjs")) {
      const file = new Map([
        ["/navigation.mjs", "navigation.mjs"],
        ["/examples/pages/users/access.mjs", "../../examples/pages/users/access.mjs"],
        ["/host.mjs", "host.mjs"],
      ]).get(pathname);
      if (!file) return route.abort();
      return route.fulfill({
        contentType: "text/javascript",
        body: readFileSync(new URL(file, import.meta.url), "utf8"),
      });
    }
    return route.fulfill({
      contentType: "text/html",
      body: '<main></main><script type="module" src="/host.mjs"></script>',
    });
  });
  const see = async (text) => page.getByText(text, { exact: true }).waitFor();
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await page.goto(origin + list);
  await click("B");
  await see("B profile");
  actor = "viewer";
  await page.goBack();
  await see(list);
  await page.goForward();
  await see("閲覧のみ");
  assert.equal(await page.locator("input").count(), 0);
  actor = null;
  await page.reload();
  await see("判定不能");
  actor = "editor";
  await page.evaluate(() => history.replaceState(history.state, "", "?tab=security"));
  await page.reload();
  await see("B security");
  await page.locator("input").fill("Draft");
  actor = "viewer";
  await click("保存");
  await see("閲覧のみ");
  assert.equal(writes.length, 0);
  actor = "editor";
  const before = reads.length;
  await click("再照合");
  await see("B security");
  assert.equal(reads.length, before + 1);
  assert.equal(await page.locator("input").inputValue(), "Person B");
  assert.equal(writes.length, 0);
  for (status of [403, 404, 200]) {
    if (status !== 403) await click("B");
    const input = page.locator("input");
    await input.fill("New");
    await page.getByRole("button", { name: "保存" }).evaluate((button) => {
      button.click();
      button.click();
    });
    if (status !== 200) {
      await see(status === 403 ? "権限なし" : "対象消失");
      assert.equal(await page.locator("input").count(), 0);
      assert.ok(page.url().includes("/B/edit"));
      await click("一覧");
    }
    await see(list);
    assert.equal(page.url(), origin + list);
  }
  assert.deepEqual(
    writes,
    Array.from({ length: 3 }, () => ["B", { name: "New", email: "B@example.test", role: "admin" }]),
  );
  await click("A");
  await see("A profile");
  await page.goBack();
  await see(list);
  await page.goForward();
  await see("A profile");
  await page.goto(origin + "/users/B/edit");
  await see("B profile");
  assert.equal(await page.locator("input").inputValue(), "Person B");
  assert.deepEqual(reads, [...Array(8).fill("B"), "A", "A", "B"]);
  console.log(JSON.stringify({ reads, writes }));
} finally {
  await browser.close();
}
