import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { authority, proposal, resolveUses, submit } from "./rules.mjs";

// User input is truncated by the DOM. Programmatic writes bypass maxLength.
const plan = await proposal();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/google-chrome" });
try {
  const page = await browser.newPage();
  const observations = [],
    requests = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.isNavigationRequest()) return route.fulfill({ contentType: "text/html", body: "<main></main>" });
    requests.push([req.method(), new URL(req.url()).pathname, req.postDataJSON()]);
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("https://example.test/");
  async function send(field, value, actor) {
    const result = submit(field, value, actor);
    if (result.body)
      await page.evaluate(
        async ({ path, method, body }) => {
          await fetch(path.replace("{userId}", "B"), {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        },
        { ...field.request, body: result.body },
      );
    return result;
  }
  for (const limit of [50, 100]) {
    plan.rules.length.value = limit;
    for (const field of Object.values(resolveUses(plan))) {
      await page.setContent("<label><span></span><input></label>");
      await page.evaluate(({ type, label, maxLength, required }) => {
        document.querySelector("span").textContent = label;
        Object.assign(document.querySelector("input"), { type, maxLength, required });
      }, field);
      const input = page.getByLabel(field.id === "user-create.email" ? "メールアドレス" : "通知先");
      const creating = field.id === "user-create.email";
      const expected = creating ? ["POST", "/users"] : ["PUT", "/users/B"];
      const start = requests.length;
      await input.evaluate(
        (el, disabled) => {
          el.disabled = disabled;
        },
        authority(undefined) !== "allowed",
      );
      assert.equal(await input.isDisabled(), true);
      await send(field, "", undefined);
      await input.evaluate(
        (el, disabled) => {
          el.disabled = disabled;
        },
        authority("editor") !== "allowed",
      );
      await send(field, "bad", "editor");
      assert.equal(requests.length, start);
      await send(field, "", "editor");
      assert.deepEqual(requests.slice(start), creating ? [] : [[...expected, {}]]);
      for (const length of [49, 50, 51, 100, 101]) {
        const value = "x".repeat(length - 7) + "@a.test";
        await input.fill("");
        await input.focus();
        await page.keyboard.insertText(value);
        const typed = await input.inputValue();
        assert.equal(typed, value.slice(0, limit));
        await input.evaluate((node, text) => {
          node.value = text;
        }, value);
        const before = requests.length;
        const actual = await send(field, await input.inputValue(), "editor");
        assert.deepEqual(requests.slice(before), length <= limit ? [[...expected, { email: value }]] : []);
        assert.deepEqual(
          actual,
          length <= limit ? { errors: [], body: { email: value } } : { errors: ["length"] },
        );
        observations.push([field.id, limit, length, typed.length, actual.errors]);
      }
    }
  }
  assert.equal(observations.length, 20);
  assert.equal(requests.length, 14);
  console.log("M36.1 Chromium", JSON.stringify({ observations, requests }));
} finally {
  await browser.close();
}
