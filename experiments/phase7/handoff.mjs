import { readFileSync } from "node:fs";
import { analyzeProject, checkApiBinding, parseYaml } from "@screen-spec/core";
import { createCompiledRuntime, createScreenRuntime } from "@screen-spec/core/runtime";
import { apiDocument, conflicts, revision } from "../m36-fields/email.mjs";

export function catalogSelection(ir, products, id, value) {
  const list = createCompiledRuntime(ir, { products: structuredClone(products) });
  const key = [id];
  if (list.send("product.quantity", { key, value }) === false || list.send("product.add", { key }) === false)
    throw new Error("Rejected selection: " + id);
  return list.snapshot().data.selected;
}

function model(ir, field, suffix) {
  const kind = ir.data.find((f) => f.name === field)?.type;
  const result = kind?.endsWith(suffix) && ir.models.find((m) => m.name === kind.slice(0, -suffix.length));
  if (!result) throw new Error("Invalid handoff contract: " + ir.name + "." + field);
  return result.fields;
}

// Project only the declared receiving fields. Never transfer a mutable row reference.
export function cartInput(catalog, cart, row) {
  const from = model(catalog, "selected", "?");
  const item = {};
  for (const { name, type } of model(cart, "items", "[]")) {
    const value = row && Object.hasOwn(row, name) ? row[name] : undefined;
    if (
      !from.some((f) => f.name === name && f.type === type) ||
      !(type === "int" ? Number.isSafeInteger(value) : type === "string" && typeof value === "string")
    )
      throw new Error(
        catalog.name + ".selected." + name + " -> " + cart.name + ".items." + name + ": expected " + type,
      );
    item[name] = value;
  }
  return { items: [item] };
}

export async function adminContract() {
  const load = (name) =>
    parseYaml(
      readFileSync(new URL("../../examples/pages/users/" + name + ".screen.yaml", import.meta.url), "utf8"),
    ).screen;
  const fields = await revision(100);
  const edit = load("edit");
  edit.fields = fields.screens[edit.id].fields;
  return { list: load("list"), edit, fields, api: apiDocument() };
}

// This checks a caller intending to submit an update, not permission to open a read-only page.
export function checkUpdate(
  { list, edit, fields, api },
  { actor, targetRole, args, to = list.transitions.toUserEdit.to },
) {
  const from = list.id + "#/transitions/toUserEdit";
  const issue = (code, path) => [{ code, from, to: to + "#/" + path }];
  const source = { transitions: { toUserEdit: { to } } };
  if (
    !to ||
    to === list.id ||
    analyzeProject([
      { id: list.id, screen: source },
      { id: edit.id, screen: {} },
    ]).some((d) => d.code === "unknown-screen-ref")
  )
    return issue("missing-screen", "");
  for (const [key, param] of Object.entries(edit.params.path)) {
    const path = "params/path/" + key;
    if (!args || !Object.hasOwn(args, key)) {
      if (param.required) return issue("missing-argument", path);
    } else if (typeof args[key] !== param.type) return issue("wrong-type", path);
  }
  const event = edit.events.submit;
  const access = createScreenRuntime(edit).available("submit", {
    actor,
    state: event.from,
    fields: { role: targetRole },
  });
  if (access.kind !== "allowed")
    return issue(access.kind === "denied" ? "forbidden" : "unobserved", "events/submit");
  const binding = event.action.apiCall;
  const problems = checkApiBinding(edit, binding, api);
  if (problems.length)
    return problems.map(({ code, at, apiAt }) => ({ code, from, to: edit.id + "#" + at, apiAt }));
  const operation = edit.apiBindings[binding].openapi.operationId;
  return conflicts(fields, api)
    .filter((message) => message.startsWith(operation + ":"))
    .map((detail) => ({ code: "api-limit", from, to: edit.id + "#/apiBindings/" + binding, detail }));
}
