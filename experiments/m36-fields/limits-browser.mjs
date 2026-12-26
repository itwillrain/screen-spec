import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { proposal, resolveUses, submit } from "./rules.mjs";

// User input is truncated by the DOM. Programmatic writes bypass maxLength.
const plan = await proposal();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/google-chrome" });
try {
  const page = await browser.newPage();
  const observations = [];
  for (const limit of [50, 100]) {
    plan.rules.length.value = limit;
    for (const field of Object.values(resolveUses(plan))) {
      await page.setContent("<label><span></span><input></label>");
      await page.evaluate(({ type, label, maxLength, required }) => {
        document.querySelector("span").textContent = label;
        Object.assign(document.querySelector("input"), { type, maxLength, required });
      }, field);
      const input = page.getByLabel(field.id === "user-create.email" ? "メールアドレス" : "通知先");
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
        const actual = submit(field, await input.inputValue(), "editor");
        assert.deepEqual(
          actual,
          length <= limit ? { errors: [], body: { email: value } } : { errors: ["length"] },
        );
        observations.push([field.id, limit, length, typed.length, actual.errors]);
      }
    }
  }
  assert.equal(observations.length, 20);
  console.log("M36.1 Chromium", JSON.stringify(observations));
} finally {
  await browser.close();
}
