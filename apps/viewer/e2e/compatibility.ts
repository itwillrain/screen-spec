import { stringifyYaml } from "@screen-spec/core";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

// Exercise the v0.1 review workbench in isolation. No deleted example, deployed
// YAML or production manifest is needed for this compatibility suite.
export async function legacyReview(page: Page, transform: (text: string) => string = (text) => text) {
  const body = transform(
    readFileSync(new URL("../../../packages/core/test/fixtures/exchange-v01.yaml", import.meta.url), "utf8"),
  );
  await page.route("**/specs/manifest.json", (route) => route.fulfill({ json: ["compat.screen.yaml"] }));
  await page.route("**/specs/compat.screen.yaml", (route) =>
    route.fulfill({ body, contentType: "text/plain" }),
  );
  await page.route("**/specs/test-data-manifest.json", (route) => route.fulfill({ json: [] }));
  await page.route("**/specs/dsl/first.json", (route) => route.fulfill({ json: { items: [], screens: {} } }));
}

// Give the generic editor a writable example in this page only. Keep the
// published DSL and generated detail read-only in the normal Viewer tests.
export async function editableUserExample(page: Page) {
  const source = "pages/users/list.view.json";
  const fixture = "pages/users/editor-example.screen.yaml";
  await page.route("**/specs/manifest.json", async (route) => {
    const files: string[] = await (await route.fetch()).json();
    await route.fulfill({ json: files.map((file) => (file === source ? fixture : file)) });
  });
  await page.route("**/specs/" + fixture, async (route) => {
    const url = new URL("list.view.json", route.request().url());
    const document = await (await route.fetch({ url: url.href })).json();
    await route.fulfill({ body: stringifyYaml(document), contentType: "text/plain" });
  });
  await page.route("**/specs/dsl/first.json", (route) => route.fulfill({ json: { items: [], screens: {} } }));
}
