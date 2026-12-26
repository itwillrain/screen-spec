import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

// Exercise the v0.1 review workbench in isolation. No deleted example, deployed
// YAML or production manifest is needed for this compatibility suite.
export async function legacyReview(page: Page, transform: (text: string) => string = (text) => text) {
  const body = transform(
    readFileSync(
      new URL("../../../packages/core/test/fixtures/exchange-v01.view.json", import.meta.url),
      "utf8",
    ),
  );
  await page.route("**/specs/manifest.json", (route) => route.fulfill({ json: ["compat.view.json"] }));
  await page.route("**/specs/compat.view.json", (route) =>
    route.fulfill({ body, contentType: "text/plain" }),
  );
  await page.route("**/specs/test-data-manifest.json", (route) => route.fulfill({ json: [] }));
  await page.route("**/specs/dsl/first.json", (route) => route.fulfill({ json: { items: [], screens: {} } }));
}
