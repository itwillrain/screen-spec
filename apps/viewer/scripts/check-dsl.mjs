import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, cpSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import { generate, summary, trial } from "../experiments/dsl-review/benchmark.mjs";
import { compile, prepareScreens } from "../experiments/dsl-review/compile.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const base = process.env.VIEWER_BASE ?? "/";
const dir = mkdtempSync(resolve(tmpdir(), "viewer-check-"));
const out = resolve(dir, "dist");
async function check(browser, url, width) {
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  try {
    const page = await context.newPage();
    const errors = [],
      files = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (request) => {
      if (request.url().includes("/specs/dsl/")) files.push(request.url().split("/").pop());
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const click = (name) => button(name).click({ timeout: 4000 });
    await page.goto(url);
    const table = page.getByRole("table", { name: "画面一覧" });
    const exchange = table
      .getByRole("row")
      .filter({ has: page.getByText("yabane-exchange", { exact: true }) });
    await expect(exchange).toHaveCount(1);
    for (const id of [
      "yabane-exchange",
      "yabane-weekly",
      "yabane-matrix",
      "role-list",
      "role-detail",
      "audit-log",
      "notification-list",
      "notification-detail",
      "notification-edit",
      "user-list",
      "user-edit",
    ])
      await expect(page.locator('[data-nav-id="' + id + '"]')).toHaveCount(1);
    await exchange.getByRole("button", { name: "CSV取り込み", exact: true }).click({ timeout: 4000 });
    await expect(page.locator(".dsl-review h1")).toHaveText("CSV取り込み");
    assert.deepEqual(files, ["first.json"]);
    const replacement = page.getByRole("checkbox", { name: "既存の計画を入れ替える" });
    for (const via of [null, "読込失敗", "0件を受信", "取消後に成功応答"]) {
      await click("2件を受信");
      await replacement.check();
      await expect(replacement).toBeChecked();
      if (via) {
        await click(via);
        await expect(replacement).toHaveCount(0);
        await expect(button("計画に反映")).toBeDisabled();
      }
      await click("2件を受信");
      await expect(replacement).not.toBeChecked();
      await expect(button("計画に反映")).toBeEnabled();
    }
    await click("初期状態に戻す");
    for (const label of ["Aを読込", "Bを再読込", "B成功（2件）", "A失敗（遅延）"]) await click(label);
    await expect(page.locator(".dsl-review [role=status]")).toContainText("Aの遅延失敗を拒否");
    await click("計画に反映の定義");
    await expect(page.getByRole("dialog")).toContainText("exchange.screen");
    const direct = page.url();
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (value) => {
            document.body.dataset.copied = value;
          },
        },
      }),
    );
    await click("定義のURLをコピー");
    await expect(page.locator("body")).toHaveAttribute("data-copied", direct);
    await click("理由に戻る");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(button("計画に反映の定義")).toBeFocused();
    await click("計画に反映");
    await click("全手順を再生");
    await expect(page.locator(".timeline")).toContainText("受理 updatePlan");
    await click("変更前後で全手順を比較");
    await expect(page.locator(".revision")).toContainText("表示値に差はありません");
    await page.goto(direct);
    await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/button applyButton/);
    await page.keyboard.press("Escape");
    await page.goto(url + "?screen=yabane-weekly&tab=fields&field=weeklyRate");
    {
      await expect(page.getByRole("dialog")).toHaveAccessibleDescription(/number weeklyRate/);
      await page.keyboard.press("Escape");
    }
    await click("期間内に戻す");
    await click("0を入力");
    await click("全手順を再生");
    await expect(page.locator(".timeline")).toContainText("2手を再生");
    await click("変更前後で全手順を比較");
    await expect(page.locator(".point")).toContainText("70%");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "overflow");
    await page.locator(".fixtures summary").click();
    await expect(page.locator(".fixtures [data-fixture]")).toHaveCount(5);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "fixture overflow",
    );
    await page.route("**/specs/manifest.json", (route) => route.fulfill({ json: [] }));
    await page.goto(url + "?screen=yabane-exchange");
    await expect(button("Aを読込")).toBeVisible();
    await expect(button("従来の仕様を開く（YAML）")).toHaveCount(0);
    for (const [id, field] of [
      ["exchange", "candidateTaskCount"],
      ["exchange", "replace"],
      ["exchange", "applyButton"],
      ["weekly", "weeklyRate"],
      ["weekly", "applyButton"],
      ...["a14", "a21", "b14", "b21"].map((id) => ["matrix", id]),
    ]) {
      await page.goto(url + "?screen=yabane-" + id + "&tab=fields&field=" + field);
      await expect(page.getByRole("dialog")).toHaveAccessibleDescription(new RegExp(" " + field + " "));
      assert.match(page.url(), /#[a-z]+\/[0-9a-f]{16}\/L[0-9]+$/);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await page.goto(url + "?screen=yabane-weekly&field=removed");
    await expect(page.getByRole("alert")).toContainText("removed");
    await page.goto(url + "?screen=yabane-weekly&mode=edit");
    await expect(page.getByText(/この画面は読み取り専用/)).toBeVisible();
    await expect(page.locator(".dsl-review pre")).toBeVisible();
    await page.goto(url + "?screen=yabane-weekly&tab=problems");
    await expect(page.getByText(/旧YAMLの診断/)).toBeVisible();
    await page.goto(url + "?screen=yabane-weekly&tab=tests");
    await expect(page.locator("[data-fixture]").first()).toBeVisible();
    await page.goto(url + "?screen=yabane-matrix&tab=tests");
    await expect(page.locator("[data-fixture]")).toHaveCount(2);
    await expect(page.getByLabel(/鈴木 2026-12-14/)).toBeDisabled();
    await page.getByLabel(/鈴木 2026-12-21/).fill("65");
    await click("b21 を変更");
    await expect(page.locator(".dsl-review [role=status]")).toContainText("b / 2026-12-21 / 65");
    await click("初期状態に戻す");
    await expect(page.getByLabel(/鈴木 2026-12-21/)).toHaveValue("30");
    await page.unroute("**/specs/manifest.json");
    await page.route("**/dsl/first.json", (route) => route.fulfill({ status: 503 }));
    await page.goto(url + "?screen=audit-log");
    await expect(page.getByText(/DSLの索引を読み込めません/)).toBeVisible();
    await expect(page.getByRole("tab").first()).toBeVisible();
    assert.deepEqual(errors, []);
    console.log("PASS Viewer", width);
  } finally {
    await context.close();
  }
}
async function main() {
  cpSync(resolve(root, "dist"), out, { recursive: true });
  const server = await preview({
    configFile: false,
    base,
    root,
    build: { outDir: out },
    preview: { host: "127.0.0.1", port: 4187 },
  });
  try {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
      const url = server.resolvedUrls.local[0];
      if (process.argv.includes("--operations")) await operations(browser, url);
      for (const width of [1280, 320]) {
        await check(browser, url, width);
        await checkConditions(browser, url, width);
      }
      await checkFixtures(browser, url);
      if (process.argv.includes("--scale")) await scale(browser, url);
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
try {
  await main();
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Use the shipped DSL project. Measure in the page so Playwright transport and
// navigation setup stay outside the interval. Wait for changed UI and a paint.
async function operations(browser, url) {
  const page = await browser.newPage();
  try {
    const destinations = {
      "role-list": "role-detail",
      "role-detail": "role-list",
      "notification-list": "notification-edit",
      "notification-detail": "notification-edit",
      "user-list": "user-edit",
    };
    for (const [id, label, prepare] of [
      ["yabane-exchange", "2件を受信"],
      [
        "yabane-weekly",
        "0を入力",
        async () => page.getByRole("button", { name: "期間内に戻す", exact: true }).click(),
      ],
      ["yabane-matrix", "b21 を変更", async () => page.getByLabel(/鈴木 2026-12-21/).fill("65")],
      ["audit-log", "次へ"],
      ["role-list", "確認者の詳細"],
      ["role-detail&roleId=R2", "一覧へ戻る"],
      ["notification-list", "お知らせを作成"],
      ["notification-detail&notificationId=N2", "編集する"],
      [
        "notification-edit",
        "プレビュー",
        async () => {
          await page.locator(".dsl-review").getByLabel("タイトル", { exact: true }).fill("確認");
          await page.locator(".dsl-review").getByLabel("本文", { exact: true }).fill("公開前");
        },
      ],
      ["user-list", "田中太郎を開く"],
      ["user-edit&userId=u-001", "編集する"],
    ]) {
      const samples = [];
      for (let i = 0; i < 7; i++) {
        await page.goto(url + "?screen=" + id);
        if (prepare) await prepare();
        const button = page.locator(".dsl-review").getByRole("button", { name: label, exact: true });
        await expect(button).toBeEnabled();
        samples.push(
          await button.evaluate(async (element, target) => {
            const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
            await frame();
            const content = () => document.querySelector(".dsl-review")?.innerHTML;
            const before = content();
            const start = performance.now();
            element.click();
            while (
              target
                ? !document.querySelector('.dsl-review[data-screen="' + target + '"]')
                : !content() || before === content()
            ) {
              if (performance.now() - start > 2000) throw Error("No update: " + element.textContent);
              await frame();
            }
            await frame();
            await frame();
            return performance.now() - start;
          }, destinations[id.split("&")[0]]),
        );
      }
      samples.sort((a, b) => a - b);
      console.log("DSL operation", id, label, "[median,max]", JSON.stringify([samples[3], samples.at(-1)]));
    }
  } finally {
    await page.close();
  }
}

async function scale(browser, url) {
  const specs = resolve(out, "specs");
  for (const file of ["manifest", "component-manifest", "test-data-manifest"])
    writeFileSync(resolve(specs, file + ".json"), "[]");
  const examples = prepareScreens(dir);
  for (const size of [180, 300]) {
    generate(size, examples, compile, dir, out);
    rmSync(resolve(specs, "dsl"), { recursive: true, force: true });
    renameSync(resolve(out, String(size)), resolve(specs, "dsl"));
    const rows = [];
    for (let i = 0; i < 12; i++) {
      const row = await trial(browser, url, size, "viewer");
      rows.push(row);
      console.log(JSON.stringify(row));
    }
    console.log("summary", size, JSON.stringify(summary(rows)));
  }
}
// Isolate the Yabane manifests without editing any source file or build output.
async function checkFixtures(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const flowIds = ["exchange", "weekly"];
    let extra = [],
      override;
    const manifest = (name, files) =>
      page.route("**/specs/" + name + ".json", (route) => route.fulfill({ json: files() }));
    await manifest("manifest", () => []);
    await manifest("test-data-manifest", () => [
      ...[...flowIds, "matrix"].map((id) => "yabane/" + id + ".fixtures.yaml"),
      ...extra,
    ]);
    await manifest("component-manifest", () => []);
    await page.route("**/specs/invalid.fixtures.yaml", (route) =>
      route.fulfill({ json: { testData: override } }),
    );
    const warnings = page.locator(".warnings li");
    const nav = (id) => page.locator('[data-nav-id="yabane-' + id + '"]');
    const open = async () => {
      await page.goto(url);
      await expect(nav("exchange")).toHaveCount(1);
      await expect(nav("weekly")).toHaveCount(1);
      await expect(page.locator('[data-nav-id^="yabane-"]')).toHaveCount(3);
    };
    const cases = {
      exchange: {
        appendCandidate: "candidateTaskCount=1 / replace=false",
        replaceCandidate: "candidateTaskCount=1 / replace=true",
      },
      weekly: {
        inherited: 'weeklyRate=""',
        explicitZero: "weeklyRate=0",
        overridden: "weeklyRate=50",
        beforeStart: "weeklyRate=0",
        afterEnd: "weeklyRate=0",
      },
    };
    {
      await open();
      await expect(warnings).toHaveCount(0);
      await expect(page.getByRole("alert")).toHaveCount(0);
      for (const id of flowIds) {
        await nav(id).click();
        const list = page.locator(".fixtures");
        await list.locator("summary").click();
        const expected = Object.entries(cases[id]);
        await expect(list.locator("[data-fixture]")).toHaveCount(expected.length);
        for (const [fixture, value] of expected) {
          const row = list.locator('[data-fixture="' + fixture + '"]');
          await expect(row.locator("p")).toHaveText(value);
          await expect(row.locator("code")).toContainText("yabane/" + id + ".fixtures.yaml");
        }
        await expect(page.getByText("従来の仕様を開く（YAML）")).toHaveCount(0);
        const link = list.getByRole("button").first();
        await link.click();
        await expect(page.getByRole("dialog")).toHaveAccessibleDescription(
          id === "exchange" ? /label candidateTaskCount/ : /number weeklyRate/,
        );
        await page.keyboard.press("Escape");
        await expect(link).toBeFocused();
      }
    }
    extra = ["invalid.fixtures.yaml"];
    for (const [screen, fixtures, reason] of [
      ["unknownScreen", [], /未知の画面/],
      ["yabane-weekly", [{ id: "bad", expected: { fields: { notAField: 1 } } }], /未知のfield "notAField"/],
      ["yabane-weekly", [{ id: "bad", params: { notAParam: 1 } }], /未知のparam "notAParam"/],
      ["yabane-exchange", [{ id: "appendCandidate" }], /testData文書間で重複/],
      ["yabane-weekly", [{ id: "same" }, { id: "same" }], /same.*重複/],
    ]) {
      override = { screen, fixtures };
      await open();
      await expect(warnings).toHaveCount(1);
      await expect(warnings).toContainText(reason);
      await expect(warnings).toContainText("invalid.fixtures.yaml");
    }
    // A field missing from the DSL index must not pass as a DSL field.
    extra = [];
    await page.route("**/specs/dsl/first.json", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      const weekly = data.items.find((item) => item.id === "yabane-weekly");
      weekly.fields = weekly.fields.filter((field) => field !== "weeklyRate");
      await route.fulfill({ json: data });
    });
    await open();
    await expect(warnings.filter({ hasText: /未知のfield "weeklyRate"/ })).toHaveCount(5);
    await page.unroute("**/specs/dsl/first.json");
    extra = ["invalid.fixtures.yaml"];
    override = { screen: "yabane-weekly", fixtures: [{ id: "bad", expected: { fields: [] } }] };
    await open();
    await expect(page.getByRole("alert")).toContainText("invalid.fixtures.yaml");
    await nav("weekly").click();
    await expect(page.locator("[data-fixture]")).toHaveCount(5);
    assert.deepEqual(errors, []);
    console.log(
      "PASS Viewer fixture checks: DSL manifest, seven CSV and weekly cases, invalid references and missing data",
    );
  } finally {
    await context.close();
  }
}

// Inject only observations into the local preview. Expected decisions stay in the test process.
async function checkConditions(browser, url, width) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  try {
    const dir = resolve(root, "../../experiments/m35-conditions");
    const cases = JSON.parse(readFileSync(resolve(dir, "cases.json"), "utf8"));
    const example = compile("experiments/m35-conditions/complete.screen", 1);
    assert.ok(example.ir);
    const item = {
      id: "complete",
      title: example.ir.title,
      kind: "observation",
      fields: example.ir.views.map((v) => v.id),
    };
    const screen = {
      ...item,
      ...example,
      button: "complete",
      observations: cases.map(([name, values]) => ({ name, values })),
    };
    await page.route("**/specs/dsl/first.json", (route) =>
      route.fulfill({ json: { items: [item], screens: { complete: screen } } }),
    );
    await page.goto(url + "?screen=complete");
    const region = page.locator('[data-screen="complete"]');
    const button = region.getByRole("button", { name: "送信", exact: true });
    for (const [name, , expected] of cases) {
      await region.getByLabel("観測入力").selectOption({ label: name });
      const status = region.getByRole("status");
      if (expected === "selected") {
        await expect(button).toBeEnabled();
        await button.click();
        await expect(status).toContainText("saving");
      } else {
        await expect(button).toBeDisabled();
        await expect(status).toContainText(
          expected === "denied"
            ? "操作不可"
            : expected === "missing-input"
              ? "pending が未指定"
              : "pending の型が不正",
        );
      }
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log("PASS Viewer conditions", width, cases.length);
  } finally {
    await page.close();
  }
}
