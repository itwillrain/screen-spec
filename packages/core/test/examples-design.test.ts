import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { load } from "js-yaml";

interface Mapping {
  target: string;
}
interface ScreenExample {
  screen: {
    design?: { images?: Array<{ url: string; mappings?: Mapping[] }> };
    layout?: {
      sections?: Array<{ fields?: string[]; items?: Array<{ field?: string; component?: string }> }>;
    };
  };
}

const examples = [
  "audit/log.screen.yaml",
  "notifications/detail.screen.yaml",
  "notifications/edit.screen.yaml",
  "notifications/list.screen.yaml",
  "permissions/role-detail.design.json",
  "permissions/role-list.design.json",
  "users/edit.screen.yaml",
  "users/list.screen.yaml",
];

describe("example design references", () => {
  it.each(examples)("%s has local images and maps every laid-out Screen Element", (relativePath) => {
    const screenPath = resolve("examples/pages", relativePath);
    const raw = readFileSync(screenPath, "utf8");
    const example: ScreenExample = relativePath.endsWith(".design.json")
      ? { screen: JSON.parse(raw) }
      : (load(raw) as ScreenExample);
    const images = example.screen.design?.images ?? [];
    expect(images.length, "design.images").toBeGreaterThan(0);

    for (const image of images) {
      expect(image.url).toMatch(/^wireframes\/.+\.svg$/);
      expect(existsSync(resolve("apps/viewer/public", image.url)), image.url).toBe(true);
      if (/\/(?:notification|role)-(?:detail|edit|list)\.svg$/.test(image.url)) {
        const svg = readFileSync(resolve("apps/viewer/public", image.url), "utf8");
        for (const mapping of image.mappings ?? []) {
          expect(svg, "missing drawn Screen Element for " + mapping.target).toContain(
            'data-screen-element="' + mapping.target + '"',
          );
        }
      }
    }

    const targets = images.flatMap((image) => image.mappings ?? []).map((mapping) => mapping.target);
    const elements = (example.screen.layout?.sections ?? []).flatMap(
      (section) =>
        section.items?.map((item) => item.field ?? item.component).filter((item): item is string => !!item) ??
        section.fields ??
        [],
    );
    for (const element of elements) {
      expect(
        targets.some((target) => target === element || target.startsWith(`${element}.`)),
        `missing Design Mapping for ${element}`,
      ).toBe(true);
    }
  });
});
