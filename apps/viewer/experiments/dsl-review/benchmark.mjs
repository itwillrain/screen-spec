import { toViewerIr } from "@screen-spec/core/runtime";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";

const sizes = [180, 300];
// Two passes through every permutation balance position and predecessor.
const orders = [
  ["all", "index", "first"],
  ["first", "index", "all"],
  ["index", "first", "all"],
  ["all", "first", "index"],
  ["first", "all", "index"],
  ["index", "all", "first"],
];
const idFor = (i) => "sample-" + String(i).padStart(3, "0");

// Generate distinct programs and compile both revisions. Never time the compiler
// as part of a browser operation. Both loading strategies use the same objects.
export function generate(count, examples, compile, dir, out) {
  const folder = resolve(out, String(count));
  mkdirSync(folder);
  const items = [],
    screens = {};
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    const kind = i % 2 ? "weekly" : "csv";
    const base = examples[kind];
    const id = idFor(i);
    const title = id + " " + base.ir.title;
    const name = "Sample" + i;
    function revision(source) {
      const file = resolve(dir, id + ".screen");
      const text = source.replace(/^screen \w+ "[^"]+"/, `screen ${name} "${title}"`);
      writeFileSync(file, text);
      const result = compile(id + ".screen", "composition-v1", file);
      assert.equal(result.ir?.name, name);
      assert.equal(result.ir.title, title);
      return result;
    }
    const item = { id, title, kind };
    const screen = {
      ...item,
      ...revision(base.source),
      after: { ...revision(base.after.source), description: base.after.description },
    };
    assert.notEqual(screen.revision, screen.after.revision);
    items.push({ ...item, fields: toViewerIr(screen.ir).items.map((view) => view.id) });
    screens[id] = screen;
    writeFileSync(resolve(folder, id + ".json"), JSON.stringify(screen));
  }
  writeFileSync(
    resolve(folder, "first.json"),
    JSON.stringify({ items, screens: { [idFor(0)]: screens[idFor(0)] } }),
  );
  writeFileSync(resolve(folder, "index.json"), JSON.stringify({ items }));
  writeFileSync(resolve(folder, "all.json"), JSON.stringify({ items, screens }));
  console.log(
    "generated",
    count,
    "screens x 2 revisions in",
    Math.round(performance.now() - start),
    "ms (includes process launch and file I/O)",
  );
}

// Capture event dispatch to the first frame after the expected DOM change.
// Wall time includes Playwright actionability, transport and locator checks.
export async function trial(browser, url, size, load) {
  const normal = load === "viewer";
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (r) => {
      if (!r.ok()) errors.push(String(r.status()) + " " + r.url());
    });
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(2000);
      window.tasks = [];
      new PerformanceObserver((list) =>
        window.tasks.push(...list.getEntries().map((t) => [t.startTime, t.duration])),
      ).observe({ type: "longtask" });
      window.watch = (selector, event, text) => {
        window.elapsed = new Promise((resolve) => {
          const timeout = setTimeout(() => resolve(null), 10000);
          let start = 0;
          const observe = () => {
            const observer = new MutationObserver(() => {
              const node = document.querySelector(selector);
              if (!node || (text && !node.textContent.includes(text))) return;
              observer.disconnect();
              window.domReady = performance.now();
              requestAnimationFrame(() => {
                clearTimeout(timeout);
                resolve(performance.now() - start);
              });
            });
            observer.observe(document, {
              subtree: true,
              childList: true,
              attributes: true,
              characterData: true,
            });
          };
          if (event)
            window.addEventListener(
              event,
              () => {
                start = performance.now();
                window.actionStart = start;
                observe();
              },
              { capture: true, once: true },
            );
          else observe();
        });
      };
      window.watch('input[type="search"]');
      window.searchReady = window.elapsed;
      window.watch('[data-screen="sample-000"] dl');
    });
    const result = {};
    const wall = {};
    const button = (name) => page.getByRole("button", { name, exact: true });
    const start = performance.now();
    await page.goto(normal ? url + "?screen=sample-000" : url + "?size=" + size + "&load=" + load, {
      waitUntil: "domcontentloaded",
    });
    const input = page.getByRole("searchbox");
    await expect(input).toBeVisible();
    wall.searchReady = performance.now() - start;
    await expect(page.locator('[data-screen="sample-000"] dl')).toBeVisible();
    wall.initial = performance.now() - start;
    result.initial = await page.evaluate(() => window.elapsed);
    result.searchReady = await page.evaluate(() => window.searchReady);
    assert.ok(Number.isFinite(result.initial) && Number.isFinite(result.searchReady));
    const resources = await page.evaluate(() =>
      [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].map(
        (r) => ({ path: new URL(r.name).pathname, bytes: r.transferSize, body: r.encodedBodySize }),
      ),
    );
    const initialFiles = resources
      .filter((r) => r.path.endsWith(".json") && (!normal || r.path.includes("/specs/dsl/")))
      .map((r) => r.path.split("/").at(-1))
      .sort();
    assert.deepEqual(
      initialFiles,
      load === "index" ? ["index.json", "sample-000.json"] : [(normal ? "first" : load) + ".json"],
    );
    result.transfer = resources.reduce((sum, r) => sum + r.bytes, 0);
    result.encoded = resources.reduce((sum, r) => sum + r.body, 0);
    assert.ok(result.encoded > 0);
    await expect(page.locator(normal ? "[data-nav-id]" : "nav button")).toHaveCount(size);
    async function time(key, event, selector, action, text = "") {
      await page.evaluate((args) => window.watch(...args), [selector, event, text]);
      const started = performance.now();
      await action();
      const target = page.locator(selector);
      if (text) await expect(target).toContainText(text);
      else await expect(target).toBeVisible();
      wall[key] = performance.now() - started;
      result[key] = await page.evaluate(() => window.elapsed);
      assert.ok(Number.isFinite(result[key]), key + " did not reach its frame");
    }
    const last = idFor(size - 1);
    await time(
      "search",
      "input",
      normal ? "nav .nav-group li:only-child [data-nav-id]" : 'nav[data-count="1"] button',
      () => input.fill(last),
      last,
    );
    const selected = '[data-screen="' + last + '"]';
    await time("select", "keydown", selected + " dl", () => input.press("Enter"));
    await expect(button("期間内に戻す")).toBeEnabled();
    await time(
      "execute",
      "click",
      selected + ' [role="status"]',
      () => button("期間内に戻す").click(),
      "期間を変更",
    );
    await expect(button("0を入力")).toBeEnabled();
    await time(
      "open",
      "click",
      "dialog[open] #definition",
      () => button("稼働率の定義").click(),
      "number weeklyRate",
    );
    await time("back", "keydown", "body:not(:has(dialog[open])) [data-screen] dl", () =>
      page.keyboard.press("Escape"),
    );
    await expect(button("稼働率の定義")).toBeFocused();
    await button("0を入力").click();
    await button("空欄に戻す").click();
    await time("replay", "click", ".timeline [aria-live]", () => button("全手順を再生").click(), "3手を再生");
    await time(
      "compare",
      "click",
      ".revision .point",
      () => button("変更前後で全手順を比較").click(),
      "初期状態",
    );
    await expect(page.locator(".revision .point")).toContainText("70%");
    const csv = idFor(size - 2);
    await input.fill(csv);
    await time("csvSelect", "keydown", '[data-screen="' + csv + '"] dl', () => input.press("Enter"));
    // Split the selected screen's cold fetch from scheduling and rendering.
    if (normal) {
      const timing = await page.evaluate((file) => {
        const entry = performance
          .getEntriesByType("resource")
          .find((r) => new URL(r.name).pathname.endsWith("/specs/dsl/" + file));
        if (!entry) throw new Error("Missing CSV resource timing");
        return [
          entry.startTime - window.actionStart,
          entry.responseEnd - entry.startTime,
          window.domReady - entry.responseEnd,
        ];
      }, csv + ".json");
      [result.csvBeforeFetch, result.csvFetch, result.csvToDom] = timing;
      result.csvToFrame = result.csvSelect - result.csvBeforeFetch - result.csvFetch - result.csvToDom;
    }
    await button("2件を受信").click();
    await time(
      "csvApply",
      "click",
      '[data-screen] [role="status"]',
      () => button("計画に反映").click(),
      "updatePlan",
    );
    await expect(page.locator("[data-screen]").getByRole("status")).toContainText("updatePlan");
    const paths = await page.evaluate(
      (normal) =>
        performance
          .getEntriesByType("resource")
          .filter((r) => !normal || new URL(r.name).pathname.includes("/specs/dsl/"))
          .map((r) => new URL(r.name).pathname.split("/").at(-1))
          .filter((path) => path.endsWith(".json")),
      normal,
    );
    assert.deepEqual(paths, load === "all" ? ["all.json"] : [...initialFiles, last + ".json", csv + ".json"]);
    result.totalTransfer = await page.evaluate(() =>
      [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].reduce(
        (sum, r) => sum + r.transferSize,
        0,
      ),
    );
    result.longest = await page.evaluate(
      (end) => Math.max(0, ...window.tasks.filter(([start]) => start < end).map(([, duration]) => duration)),
      result.initial,
    );
    await cdp.send("HeapProfiler.collectGarbage");
    result.heap = (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576;
    assert.deepEqual(errors, []);
    return { size, load, ...result, wall };
  } finally {
    await context.close();
  }
}

export function summary(rows) {
  function stats(items) {
    return Object.fromEntries(
      Object.keys(items[0]).map((key) => {
        const values = items.map((item) => item[key]).sort((a, b) => a - b);
        const middle = values.length / 2;
        const median = (values[Math.floor(middle)] + values[Math.ceil(middle) - 1]) / 2;
        return [key, [median, values.at(-1)].map((n) => Number(n.toFixed(1)))];
      }),
    );
  }
  const metrics = rows.map(({ run: _run, size: _size, load: _load, wall: _wall, ...values }) => values);
  return { browser: stats(metrics), wall: stats(rows.map((row) => row.wall)) };
}

export async function measure(options, examples, compile, dir) {
  for (const size of sizes) generate(size, examples, compile, dir, options.build.outDir);
  const server = await preview(options);
  try {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
      console.log("Chromium", browser.version(), "Node", process.version);
      for (const size of sizes) {
        const samples = { all: [], index: [], first: [] };
        for (let i = 0; i < orders.length * 2; i++) {
          for (const load of orders[i % orders.length]) {
            const row = await trial(browser, server.resolvedUrls.local[0], size, load);
            samples[load].push(row);
            console.log(
              JSON.stringify({ run: i + 1, ...row }, (_, v) =>
                typeof v === "number" ? Math.round(v * 10) / 10 : v,
              ),
            );
          }
        }
        for (const [load, rows] of Object.entries(samples)) {
          console.log("summary", size, load, "[median,max]", JSON.stringify(summary(rows)));
        }
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
