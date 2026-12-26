// Role and audit assertions run against the published compiler output in screen.e2e.mjs.
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeProject } from "../src/index.js";
import { resolveDocument } from "../src/node.js";

const examples = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../../examples");
const screens = [
  "pages/notifications/detail.screen.yaml",
  "pages/notifications/edit.screen.yaml",
  "pages/notifications/list.screen.yaml",
  "pages/users/edit.screen.yaml",
  "pages/users/list.screen.yaml",
];

describe("large sample project", () => {
  it("reports the audit link when the compiled screens are missing", async () => {
    const documents = await Promise.all(
      screens.map(async (path) => {
        const document = (await resolveDocument(resolve(examples, path))) as { screen?: { id: string } };
        return { id: document.screen!.id, screen: document.screen };
      }),
    );

    // The CLI suite resolves the actual compiled document and all eight screens together.
    expect(analyzeProject(documents)).toEqual([
      expect.objectContaining({
        code: "unknown-screen-ref",
        where: "user-list",
        message: expect.stringContaining('"audit-log"'),
      }),
    ]);
  });
});
