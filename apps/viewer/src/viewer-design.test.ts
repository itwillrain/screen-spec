import { expect, it } from "vitest";
import { createDesignRegistry } from "./viewer-design";
it("未知のIDと未登録の表示部品だけを標準に戻す", () => {
  const Inspector = () => null;
  const resolve = createDesignRegistry({ sample: { Inspector } });
  expect(resolve("unknown")).toBe(resolve());
  expect(resolve("sample").Inspector).toBe(Inspector);
  expect(resolve("sample").Directory).toBe(resolve().Directory);
});
