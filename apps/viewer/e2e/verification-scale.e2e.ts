import { writeFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

import { project } from "../../../scripts/project-scale.mjs";

for (const count of [180, 300]) {
  test(count + "画面からキーボードで検索し操作検証に移る", async ({ page, browser }, testInfo) => {
    test.setTimeout(60000);
    const { files, shared } = project(count);
    const reads = new Map<string, number>();
    const cdp = await page.context().newCDPSession(page);
    await page.route("**/specs/**", async (route) => {
      const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
      if (name.endsWith("manifest.json")) {
        const json =
          name === "manifest.json"
            ? [...files.keys()]
            : name === "component-manifest.json"
              ? ["shared.yaml"]
              : [];
        return route.fulfill({ json });
      }
      const body = name === "shared.yaml" ? shared : files.get(name);
      if (!body) return route.abort();
      reads.set(name, (reads.get(name) ?? 0) + 1);
      await route.fulfill({ body, contentType: "text/plain" });
    });
    // Profiling changes timings. Keep it out of the standard comparison.
    const profileStartup = process.env.VIEWER_CPU_PROFILE === "1";
    if (profileStartup) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 1000 });
      await cdp.send("Profiler.start");
    }
    await page.goto("/?screen=sample-0");
    const search = page.getByRole("searchbox", { name: "画面を検索" });
    await expect(search).toBeVisible({ timeout: 30000 });

    const elapsed = () => page.evaluate(() => performance.now());
    const ready = await elapsed();
    const startup = profileStartup ? await cdp.send("Profiler.stop") : undefined;
    const searchStart = profileStartup ? await elapsed() : ready;
    await search.fill("sample-" + (count - 1));
    const match = page.locator(".nav-group button");
    await expect(match).toHaveCount(1);
    const filtered = await elapsed();
    await match.press("Enter");
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp("比較画面 " + (count - 1)) }),
    ).toBeVisible();
    const tab = page.getByRole("tab", { name: "検証", exact: true });
    await tab.press("Enter");
    const run = page.getByRole("button", { name: "検証する" });
    await expect(run).toBeVisible();
    const opened = await elapsed();
    await run.press("Enter");
    await expect(page.locator(".verdict")).toHaveText("判定不能");
    const checked = await elapsed();
    expect(reads.size).toBe(count + 1);
    expect([...reads.values()].every((n) => n === 1)).toBe(true);
    if (startup) {
      await writeFile(
        testInfo.outputPath("startup-" + count + ".cpuprofile"),
        JSON.stringify(startup.profile),
      );
    }
    await cdp.send("HeapProfiler.collectGarbage");
    const heapMiB = (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576;
    console.log(
      JSON.stringify({
        count,
        ready,
        search: filtered - searchStart,
        profileStartup,
        open: opened - filtered,
        verify: checked - opened,
        heapMiB,
        reads: reads.size,
        chromium: browser.version(),
      }),
    );
  });
}
