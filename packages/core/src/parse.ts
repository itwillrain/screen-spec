import yaml from "js-yaml";

/**
 * YAML テキストを JS 値へパースする。
 * Fixture・共通部品・外部契約用。
 */
export function parseYaml(text: string): unknown {
  return yaml.load(text);
}

/** 画面の交換形式はコンパイラ出力の厳密な JSON に限定する。 */
export function parseSpec(text: string, uri: string): unknown {
  const name = new URL(uri).pathname;
  if (name.endsWith(".view.json")) return JSON.parse(text);
  const retired =
    "画面YAMLは廃止されました。画面は .screen で記述し、生成結果には .view.json を使用してください。";
  if (/\.screen\.ya?ml$/i.test(name)) throw new Error(retired);
  const value = parseYaml(text);
  if (value && typeof value === "object" && Object.hasOwn(value, "screen")) throw new Error(retired);
  return value;
}

export function stringifyYaml(value: unknown): string {
  return yaml.dump(value, { noRefs: true, lineWidth: 100, sortKeys: false });
}
