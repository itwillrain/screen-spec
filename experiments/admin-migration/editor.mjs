import { readFileSync } from "node:fs";
const effects = {},
  openapi = {};
for (const [folder, spec] of [
  ["audit", "users"],
  ["users", "users"],
  ["permissions", "permissions"],
  ["notifications", "notifications"],
]) {
  const file = new URL("../../examples/pages/" + folder + "/contracts.tsv", import.meta.url);
  for (const line of readFileSync(file, "utf8").trim().split(/\r?\n/)) {
    const [id, effect] = line.split("\t");
    if (
      !/^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(id) ||
      !["read", "change"].includes(effect) ||
      Object.hasOwn(effects, id)
    )
      throw Error("Invalid or duplicate operation: " + id);
    effects[id] = effect;
    openapi[id.split(".")[0]] = "examples/openapi/" + spec + ".yaml";
  }
}
const settings = { effects, openapi };
const key = process.argv[2];
if (key !== undefined && !Object.hasOwn(settings, key)) throw Error("Expected effects or openapi");
console.log(JSON.stringify(key ? settings[key] : settings));
