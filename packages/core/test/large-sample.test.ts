// Role and audit assertions run against the published compiler output in screen.e2e.mjs.
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateDocument } from "../src/node.js";

const examples = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../../examples");
const screens = ["pages/users/edit.view.json", "pages/users/list.view.json"];

describe("large multi-domain sample", () => {
  it.each(screens)("%s is a valid Screen Specification", async (path) => {
    const result = await validateDocument(resolve(examples, path));
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
  });
});
