import { compileAdmin } from "../../examples/pages/compile.mjs";
import { readFileSync } from "node:fs";
import { compareSpecifications, parseYaml, resolveRefs, stringifyYaml } from "@screen-spec/core";
import { prepareButtonObservation } from "@screen-spec/core/runtime";

const examples = new URL("../../examples/", import.meta.url);
const master = new URL("components/fields.yaml", examples);
const apiUrl = new URL("openapi/users.yaml", examples);
const read = (url) => readFileSync(url, "utf8");
export const catalog = () => parseYaml(read(master));
export const apiDocument = () => parseYaml(read(apiUrl));

// Overlay the proposed policy in memory. Neither published examples nor API contracts change.
export async function revision(limit, label, document = catalog()) {
  const proposed = structuredClone(document);
  const field = proposed.components.fields.EmailField;
  if (!field.$ref) {
    if (!Number.isSafeInteger(limit) || limit < 1 || field.validations.some((v) => v.rule === "maxLength"))
      throw new Error("Invalid or duplicate limit at fields.yaml#/components/fields/EmailField/validations");
    field.validations.push({ rule: "maxLength", value: limit, message: "文字数の上限を超えています" });
    if (label !== undefined) field.label = label;
  }
  const files = new Map([[master.href, stringifyYaml(proposed)]]);
  for (const name of ["validations", "options"]) {
    const url = new URL("components/" + name + ".yaml", examples);
    files.set(url.href, read(url));
  }
  const screens = {};
  for (const url of [
    new URL("create.json", import.meta.url),
    new URL("pages/users/edit.view.json", examples),
    new URL("pages/users/list.view.json", examples),
  ]) {
    const doc = url.pathname.endsWith(".view.json")
      ? compileAdmin(url.pathname.endsWith("edit.view.json") ? "user-edit" : "user-list").document
      : parseYaml(read(url));
    const { id, fields, apiBindings } = doc.screen ?? doc;
    const resolved = await resolveRefs(fields, url.href, (uri) => {
      if (!files.has(uri)) throw new Error("Unexpected field reference: " + uri);
      return files.get(uri);
    });
    screens[id] = { fields: resolved, apiBindings, url };
  }
  return { screens };
}

export function requests(screen, key) {
  const result = [];
  for (const { request, openapi } of Object.values(screen.apiBindings ?? {})) {
    for (const [property, expr] of Object.entries(request?.body ?? {})) {
      if (expr !== "{fields." + key + "}") continue;
      if (new URL(openapi.specRef, screen.url).href !== apiUrl.href) throw new Error(openapi.specRef);
      result.push({ operation: openapi.operationId, property });
    }
  }
  return result;
}

export function impact(before, after) {
  const inputs = new Set(),
    operations = new Set(),
    tests = new Set();
  for (const { screen, field } of compareSpecifications(before, after, [])) {
    const id = screen + "." + field;
    const a = before.screens[screen].fields[field],
      b = after.screens[screen].fields[field];
    inputs.add(id);
    if (a.label !== b.label) tests.add(id + ".label");
    if (limitOf(a) !== limitOf(b)) {
      tests.add(id + ".length");
      for (const { operation, property } of requests(after.screens[screen], field))
        operations.add(operation + "." + property);
    }
  }
  return { inputs: [...inputs].sort(), requests: [...operations].sort(), tests: [...tests].sort() };
}
const limitOf = (field) => field.validations.find((v) => v.rule === "maxLength")?.value;

export function conflicts(version, api) {
  const result = [];
  const operations = Object.values(api.paths).flatMap((path) => Object.values(path));
  for (const screen of Object.values(version.screens)) {
    for (const [key, field] of Object.entries(screen.fields)) {
      if (field.type !== "email" || limitOf(field) === undefined) continue;
      for (const { operation, property } of requests(screen, key)) {
        const op = operations.find((o) => o.operationId === operation);
        const ref = op?.requestBody?.content?.["application/json"]?.schema?.$ref;
        if (!ref?.startsWith("#/components/schemas/"))
          throw new Error("Missing request schema: " + operation);
        const schema = api.components.schemas[ref.slice("#/components/schemas/".length)];
        const { maxLength } = schema.properties[property];
        if (maxLength !== undefined && limitOf(field) > maxLength) {
          const index = field.validations.findIndex((v) => v.rule === "maxLength");
          result.push(
            operation +
              ": fields.yaml#/components/fields/EmailField/validations/" +
              index +
              "/value (" +
              limitOf(field) +
              ") > users.yaml" +
              ref +
              "/properties/" +
              property +
              "/maxLength (" +
              maxLength +
              ")",
          );
        }
      }
    }
  }
  return result.sort();
}

// Compile only the input and its submit decision. Pattern validation runs at the input boundary.
export function prepareInput(version, id) {
  const [screen, key] = id.split(".");
  const field = version.screens[screen].fields[key];
  const { type, label, required, validations } = field;
  const maxLength = limitOf(field);
  const pattern = validations.find((v) => v.rule === "pattern")?.value;
  if (key !== "email" || type !== "email" || !required || !pattern || !maxLength)
    throw new Error("Unsupported email field: " + id);
  const format = new RegExp(pattern);
  const source = `screen EmailForm "${screen}" {
  draft { email: string = "" }
  data { valid: bool }
  state { initial idle, saving }
  text address ${JSON.stringify(label)} bind email
  button save "保存" -> submit
  action submit: idle -> saving require valid
}`;
  return {
    attributes: { type, required, maxLength, pattern },
    source,
    observe(ir) {
      const evaluate = prepareButtonObservation(ir, "save");
      return (fields) => {
        const email = fields.email;
        const valid = typeof email === "string" && email.length <= maxLength && format.test(email);
        return evaluate({ ...fields, valid });
      };
    },
  };
}
