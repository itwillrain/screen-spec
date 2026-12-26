// Compare authored contracts before switching a screen to the executable IR.
const sections = [
  "fields",
  "events",
  "states",
  "data",
  "route",
  "params",
  "design",
  "layout",
  "ui",
  "transitions",
  "apiBindings",
  "accessControl",
  "fieldBindings",
];

function index(screens) {
  const result = new Map();
  for (const screen of screens) {
    if (!screen.id || result.has(screen.id)) throw Error("Missing or duplicate screen ID: " + screen.id);
    result.set(screen.id, screen);
  }
  return result;
}

export function compareContracts(before, after) {
  const source = index(before),
    target = index(after),
    changes = [];
  function compare(a, b, path) {
    if (Object.is(a, b)) return;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) {
      changes.push(path);
      return;
    }
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const escaped = key.replaceAll("~", "~0").replaceAll("/", "~1");
      compare(
        Object.hasOwn(a, key) ? a[key] : undefined,
        Object.hasOwn(b, key) ? b[key] : undefined,
        path + "/" + escaped,
      );
    }
  }
  for (const id of new Set([...source.keys(), ...target.keys()])) {
    if (!source.has(id) || !target.has(id)) {
      changes.push(id + "#");
      continue;
    }
    for (const name of sections) compare(source.get(id)[name], target.get(id)[name], id + "#/" + name);
  }
  return changes.sort();
}

export function routeGaps(screens, apis) {
  const operations = new Map();
  for (const api of apis)
    for (const item of Object.values(api.paths)) {
      for (const op of Object.values(item)) {
        if (!op.operationId) continue;
        if (operations.has(op.operationId)) throw Error("Ambiguous operation: " + op.operationId);
        const params = new Map();
        for (const p of [...(item.parameters ?? []), ...(op.parameters ?? [])]) {
          if (p.in === "path") params.set(p.name, p);
        }
        operations.set(op.operationId, params);
      }
    }
  const gaps = [];
  for (const screen of screens)
    for (const [name, binding] of Object.entries(screen.apiBindings ?? {})) {
      const id = binding.openapi.operationId;
      const params = operations.get(id);
      if (!params) throw Error("Unknown operation: " + id);
      for (const key of params.keys()) {
        const value = binding.request?.path?.[key];
        const route = typeof value === "string" && /^\{screen\.route\.([\w]+)\}$/.exec(value);
        if (
          !route ||
          !screen.params?.path?.[route[1]]?.required ||
          !screen.route.includes("{" + route[1] + "}")
        )
          gaps.push(screen.id + "#/apiBindings/" + name + "/request/path/" + key);
      }
    }
  return gaps.sort();
}
