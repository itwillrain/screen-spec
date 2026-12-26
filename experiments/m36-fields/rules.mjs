import { accessFor, accessControl } from "../../examples/pages/users/access.mjs";
import { apiDocument, revision, requests } from "./email.mjs";

const definition = "fields.yaml#/components/fields/EmailField";

const checks = ["required", "format", "length", "label"];
// Reuse the compiled bindings and resolved pure references. Only the
// experiment's PUT accepts an omitted email, unlike public UserInput.
export async function proposal() {
  const { screens } = await revision(50);
  const field = screens["user-create"].fields.email;
  const api = apiDocument();
  const schema = api.paths["/users/{userId}"].put.requestBody.content["application/json"].schema;
  api.components.schemas.OptionalEmail = {
    type: "object",
    properties: { email: structuredClone(api.components.schemas.UserInput.properties.email) },
  };
  schema.$ref = "#/components/schemas/OptionalEmail";
  const uses = ["user-create", "user-edit"].map((screen) => {
    const source = screens[screen];
    const destinations = requests(source, "email");
    if (destinations.length !== 1 || JSON.stringify(source.fields.email) !== JSON.stringify(field))
      throw Error(screen + " diverged from " + definition);
    const request = destinations[0];
    const matches = Object.entries(api.paths).flatMap(([path, methods]) =>
      Object.entries(methods)
        .filter(([, op]) => op.operationId === request.operation)
        .map(([method]) => ({ path, method: method.toUpperCase() })),
    );
    if (matches.length !== 1) throw Error("Unresolved endpoint: " + request.operation);
    return { id: screen + ".email", ref: "EmailField", request: { ...request, ...matches[0] } };
  });
  uses[1].exception = { label: "通知先", required: false, reason: "通知先を変更しない場合は送信を省略する" };
  const rule = (name) => field.validations.find((v) => v.rule === name);
  return {
    controls: {
      "user-list.email": { kind: "display", source: "row.email" },
      "user-edit.altEmail": { kind: "other", source: screens["user-edit"].fields.altEmail },
      ...Object.fromEntries(
        ["/users", "/users/{userId}"].map((path) => {
          const get = api.paths[path].get;
          return [get.operationId, { kind: "read", source: get }];
        }),
      ),
    },
    master: { id: "EmailField", label: field.label, type: field.type, required: field.required },
    rules: {
      required: { ...rule("required"), at: "validations.yaml#/components/validations/Required" },
      format: { ...rule("pattern"), at: "validations.yaml#/components/validations/EmailFormat" },
      length: { ...rule("maxLength"), at: definition + "/validations/2", unit: "UTF-16" },
    },
    uses,
    api,
  };
}
export function resolveUses({ master, rules, uses }) {
  const fields = {};
  for (const [index, use] of uses.entries()) {
    const fail = (reason) => {
      throw Error(reason + " at uses/" + index + " " + use.id + " → " + definition);
    };
    if (Object.hasOwn(fields, use.id)) fail("duplicate");
    if (use.ref !== master.id) fail("missing");
    if (master.ref === master.id) fail("cycle");
    if (master.ref !== undefined) fail("missing");
    const exception = use.exception;
    if (exception !== undefined && (typeof exception?.reason !== "string" || !exception.reason.trim()))
      fail("reason");
    if (
      Object.keys(use).some((k) => !["id", "ref", "request", "exception"].includes(k)) ||
      Object.keys(exception ?? {}).some((k) => !["label", "required", "reason"].includes(k)) ||
      master.type !== "email" ||
      rules.required.rule !== "required" ||
      rules.format.rule !== "pattern" ||
      !rules.format.value ||
      rules.length.rule !== "maxLength" ||
      (exception?.label !== undefined && (typeof exception.label !== "string" || !exception.label.trim())) ||
      !master.required ||
      (exception?.required !== undefined && typeof exception.required !== "boolean") ||
      !Number.isSafeInteger(rules.length.value) ||
      rules.length.value < 1
    )
      fail("override");
    fields[use.id] = {
      id: use.id,
      definition,
      master: master.id,
      type: master.type,
      label: exception?.label ?? master.label,
      required: exception?.required ?? master.required,
      reason: exception?.reason,
      request: use.request,
      format: rules.format.value,
      exclude: rules.format.exclude,
      maxLength: rules.length.value,
      unit: rules.length.unit,
      checks: Object.entries(rules).map(([code, r]) => ({
        code,
        at: r.at,
        when: code === "required" ? "required && empty" : "nonempty",
        on: "submit",
      })),
      tests: checks.map((k) => use.id + "." + k),
    };
  }
  return fields;
}
export function authority(actor) {
  if (!Object.hasOwn(accessControl.roles, actor)) return "unknown";
  const rights = accessFor(actor);
  return rights.canEdit && rights.canChangeEmail && rights.canSubmit ? "allowed" : "forbidden";
}
export function submit(field, email, actor) {
  const permission = authority(actor);
  if (permission !== "allowed") return { errors: [permission] };
  if (email === "") return field.required ? { errors: ["required"] } : { errors: [], body: {} };
  if (
    typeof email !== "string" ||
    !new RegExp(field.format).test(email) ||
    (field.exclude && email.split("@")[1].toLowerCase() === field.exclude)
  )
    return { errors: ["format"] };
  if (email.length > field.maxLength) return { errors: ["length"] };
  return { errors: [], body: { [field.request.property]: email } };
}
export function checkContract(fields, api) {
  const problems = [];
  for (const {
    id,
    request: { operation, property },
    required,
    maxLength,
  } of Object.values(fields)) {
    const op = Object.values(api.paths)
      .flatMap((p) => Object.values(p))
      .find((v) => v.operationId === operation);
    const source = op?.requestBody?.content?.["application/json"]?.schema;
    const ref = source?.$ref;
    const schema = ref?.startsWith("#/components/schemas/")
      ? api.components.schemas[ref.split("/").at(-1)]
      : undefined;
    const target = schema?.properties?.[property];
    const issue = (code, path) =>
      problems.push({ code, at: id + " → " + definition, operation, apiAt: "users.yaml" + path });
    if (
      !target ||
      target.type !== "string" ||
      [source, schema, target].some((s) => s.allOf || s.oneOf || s.anyOf)
    ) {
      issue("unresolved", ref ?? "#/" + operation);
      continue;
    }
    if (target.maxLength !== undefined && maxLength > target.maxLength)
      issue("maxLength", ref + "/properties/" + property + "/maxLength");
    if (!required && schema.required?.includes(property)) issue("required", ref + "/required");
  }
  return problems;
}
export function compareUses(before, after, controls, api) {
  const changed = { inputs: [], requests: [], tests: [] };
  const unchanged = [],
    unknown = [];
  for (const [key, control] of Object.entries(controls)) {
    if (!control.source || (control.kind === "read" && control.source.requestBody)) unknown.push(key);
    else unchanged.push(key);
  }
  for (const issue of checkContract(after, api))
    if (issue.code === "unresolved") unknown.push(issue.operation);
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[id],
      b = after[id];
    if (
      !a ||
      !b ||
      a.request.operation !== b.request.operation ||
      a.request.property !== b.request.property
    ) {
      unknown.push(id);
      continue;
    }
    const delta = {
      label: a.label !== b.label,
      required: a.required !== b.required,
      format: a.format !== b.format || a.exclude !== b.exclude,
      length: a.maxLength !== b.maxLength,
    };
    (Object.values(delta).some(Boolean) ? changed.inputs : unchanged).push(id);
    if (!unknown.includes(b.request.operation))
      (delta.required || delta.format || delta.length ? changed.requests : unchanged).push(
        b.request.operation + "." + b.request.property,
      );
    for (const name of checks) (delta[name] ? changed.tests : unchanged).push(id + "." + name);
  }
  return { changed, unchanged, unknown };
}
