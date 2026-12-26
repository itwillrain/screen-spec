import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { workspaceFile } from "../src/workspace.js";
const fixture = new URL("../package.json", import.meta.url);
it("ワークスペース外の参照を読まない", async () => {
  const root = fileURLToPath(new URL(".", fixture));
  await expect(workspaceFile(root, fixture.href)).resolves.toBe(fileURLToPath(fixture));
  await expect(workspaceFile(root, new URL("../../README.md", fixture).href)).rejects.toThrow();
  await expect(workspaceFile(root, "https://example.org/x.yaml")).rejects.toThrow();
});
