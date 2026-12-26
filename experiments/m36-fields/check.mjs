import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { revision, prepareInput, impact } from "./email.mjs";

const before = await revision(50),
  after = await revision(100);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const dir = mkdtempSync(join(tmpdir(), "m36-"));
try {
  const page = await browser.newPage();
  const sourceFile = join(dir, "email.screen");
  const changes = impact(before, after);
  console.log(changes);
  for (const [version, limit] of [
    [before, 50],
    [after, 100],
  ]) {
    for (const id of changes.inputs) {
      const { attributes, source, observe } = prepareInput(version, id);
      writeFileSync(sourceFile, source);
      const ir = JSON.parse(
        execFileSync(process.env.SCREEN_SPEC_COMPILER, [sourceFile, "--ir"], { encoding: "utf8" }),
      );
      const submit = observe(ir);
      await page.setContent("<label><span></span><input></label>");
      await page.evaluate(
        ({ attrs, label }) => {
          document.querySelector("span").textContent = label;
          Object.assign(document.querySelector("input"), attrs);
        },
        { attrs: attributes, label: ir.views[0].label },
      );
      const input = page.getByLabel("メールアドレス");
      for (const length of [49, 50, 51, 100, 101]) {
        const email = "x".repeat(length - 5) + "@a.co";
        await input.fill("");
        await input.focus();
        await page.keyboard.insertText(email);
        const actual = await input.inputValue();
        assert.equal(actual, email.slice(0, limit));
        assert.equal(actual === email, length <= limit);
        assert.equal(submit({ email }).kind, length <= limit ? "selected" : "denied");
        assert.equal(
          await input.evaluate((el) => el.checkValidity()),
          submit({ email: actual }).kind === "selected",
        );
      }
      const samples = [];
      const inputs = [{ email: "x@a.co" }, { email: "bad" }];
      for (let round = 0; round < 10; round++) {
        let allowed = 0;
        const start = performance.now();
        for (let i = 0; i < 10000; i++) if (submit(inputs[i % 2]).kind === "selected") allowed++;
        if (round) samples.push(performance.now() - start);
        assert.equal(allowed, 5000);
      }
      console.log(
        id,
        limit,
        "5 boundaries passed, median ms / 10000",
        samples.sort((a, b) => a - b)[4].toFixed(2),
      );
    }
  }
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
