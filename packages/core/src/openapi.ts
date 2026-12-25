// OpenAPI ドキュメントから operation を解決する軽量ユーティリティ。
// OpenAPI 内部の $ref（#/components/...）とパス階層 parameters に対応する。

export interface OpenApiParameter {
  name: string;
  in: string; // path / query / header / cookie
  required?: boolean;
  type?: string;
}

export interface OpenApiOperation {
  operationId: string;
  method: string; // GET / PUT / POST ...
  path: string; // /users/{userId}
  summary?: string;
  parameters: OpenApiParameter[];
  /** requestBody(application/json) のトップレベルプロパティ名 */
  requestFields: string[];
  /** 2xx レスポンス(application/json) のトップレベルプロパティ名 */
  responseFields: string[];
}

const HTTP_METHODS = ["get", "put", "post", "delete", "patch", "options", "head", "trace"];

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** OpenAPI 内部参照（#/a/b/c）を解決する。深さ制限つきで循環を防ぐ。 */
function deref(root: unknown, node: unknown, depth = 0): unknown {
  if (depth > 20 || !isObject(node)) return node;
  const ref = node.$ref;
  if (typeof ref !== "string" || !ref.startsWith("#/")) return node;
  const parts = ref
    .slice(2)
    .split("/")
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  let current: unknown = root;
  for (const part of parts) {
    if (!isObject(current) || !Object.hasOwn(current, part)) return undefined;
    current = current[part];
  }
  return deref(root, current, depth + 1);
}

function topLevelProps(root: unknown, schema: unknown): string[] {
  const s = deref(root, schema);
  if (isObject(s) && isObject(s.properties)) return Object.keys(s.properties);
  return [];
}

/** { content: { "application/json": { schema } } } から schema を取り出す（$ref 解決込み）。 */
function jsonSchema(root: unknown, container: unknown): unknown {
  const c = deref(root, container);
  if (!isObject(c) || !isObject(c.content)) return undefined;
  const json = c.content["application/json"];
  return isObject(json) ? json.schema : undefined;
}

function schemaType(root: unknown, schema: unknown): string | undefined {
  const s = deref(root, schema);
  if (isObject(s) && typeof s.type === "string") return s.type;
  return undefined;
}

/** path-item と operation の parameters をマージする（name+in で operation 側が優先）。 */
function collectParameters(root: unknown, itemParams: unknown, opParams: unknown): OpenApiParameter[] {
  const byKey = new Map<string, OpenApiParameter>();
  for (const list of [itemParams, opParams]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const p = deref(root, raw);
      if (!isObject(p) || typeof p.name !== "string" || typeof p.in !== "string") continue;
      byKey.set(`${p.in}:${p.name}`, {
        name: p.name,
        in: p.in,
        required: p.required === true,
        type: schemaType(root, p.schema),
      });
    }
  }
  return [...byKey.values()];
}

function firstSuccessResponse(responses: unknown): unknown {
  if (!isObject(responses)) return undefined;
  for (const [code, res] of Object.entries(responses)) {
    if (code.startsWith("2") || code === "default") return res;
  }
  return undefined;
}

function responseSchema(openapi: unknown, operationId: string): unknown {
  if (!isObject(openapi) || !isObject(openapi.paths)) return undefined;
  for (const item of Object.values(openapi.paths)) {
    if (!isObject(item)) continue;
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (isObject(op) && op.operationId === operationId)
        return jsonSchema(openapi, firstSuccessResponse(op.responses));
    }
  }
  return undefined;
}

/** 2xx JSONレスポンス内にproperty pathが存在するか。検証不能ならundefined。 */
export function hasResponsePath(openapi: unknown, operationId: string, path: string): boolean | undefined {
  let current = responseSchema(openapi, operationId);
  if (current === undefined) return undefined;
  for (const part of path.split(".")) {
    current = deref(openapi, current);
    if (!isObject(current)) return undefined;
    if (typeof current.$ref === "string") return undefined;
    if (current.type === "array") {
      current = deref(openapi, current.items);
      if (!isObject(current) || typeof current.$ref === "string") return undefined;
    }
    if (!isObject(current.properties)) return current.type === "object" ? false : undefined;
    if (!(part in current.properties)) return false;
    current = current.properties[part];
  }
  return true;
}

/** operationId で operation を検索し、要約情報を返す。見つからなければ undefined。 */
export function findOperation(openapi: unknown, operationId: string): OpenApiOperation | undefined {
  if (!isObject(openapi) || !isObject(openapi.paths)) return undefined;
  for (const [path, item] of Object.entries(openapi.paths)) {
    if (!isObject(item)) continue;
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (!isObject(op) || op.operationId !== operationId) continue;
      return {
        operationId,
        method: method.toUpperCase(),
        path,
        summary: typeof op.summary === "string" ? op.summary : undefined,
        parameters: collectParameters(openapi, item.parameters, op.parameters),
        requestFields: topLevelProps(openapi, jsonSchema(openapi, op.requestBody)),
        responseFields: topLevelProps(openapi, jsonSchema(openapi, firstSuccessResponse(op.responses))),
      };
    }
  }
  return undefined;
}

interface SourceField {
  type?: string;
  required?: boolean;
  default?: unknown;
}

interface ApiAction {
  action?: { apiCall?: string };
  onError?: { to?: string; cases?: readonly { when?: { status?: number; code?: string }; to?: string }[] };
}

export interface ApiContractScreen {
  fields?: Record<string, SourceField>;
  params?: { path?: Record<string, SourceField>; query?: Record<string, SourceField> };
  data?: Record<string, { schema?: SourceField }>;
  apiBindings?: Record<
    string,
    {
      openapi?: { operationId?: string };
      request?: Partial<Record<"path" | "query" | "body", Record<string, unknown>>>;
      response?: { mapping?: Record<string, string> };
    }
  >;
  events?: Record<string, ApiAction & { branches?: readonly ApiAction[] }>;
}

export interface ApiContractIssue {
  code:
    | "unknown-binding"
    | "unknown-operation"
    | "missing-required"
    | "missing-property"
    | "optional-source"
    | "type-mismatch"
    | "unsupported"
    | "undeclared-code"
    | "undeclared-status"
    | "unhandled-status";
  at: string;
  apiAt?: string;
  detail: string;
}

function segment(key: string) {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}

function family(type?: string) {
  switch (type) {
    case "string":
    case "text":
    case "email":
    case "select":
      return "string";
    case "number":
    case "integer":
      return "number";
    case "checkbox":
    case "boolean":
      return "boolean";
    case "array":
      return "array";
  }
}

interface Located {
  value: unknown;
  pointer: string;
}

function locate(root: unknown, value: unknown, pointer: string): Located {
  const seen = new Set<string>();
  while (isObject(value) && typeof value.$ref === "string") {
    const ref: string = value.$ref;
    if (!ref.startsWith("#/") || seen.has(ref) || seen.size >= 20 || Object.keys(value).length !== 1)
      return { value: undefined, pointer };
    seen.add(ref);
    pointer = ref.slice(1);
    value = root;
    for (const part of pointer.slice(1).split("/")) {
      const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
      if (!isObject(value) || !Object.hasOwn(value, key)) return { value: undefined, pointer };
      value = value[key];
    }
  }
  if (
    isObject(value) &&
    ["oneOf", "anyOf", "allOf", "not", "if", "$dynamicRef"].some((k) => Object.hasOwn(value, k))
  )
    return { value: undefined, pointer };
  return { value, pointer };
}

function locatedJson(root: unknown, container: Located): Located {
  if (container.value === undefined) return container;
  const path = container.pointer + "/content/application~1json/schema";
  return locate(root, jsonSchema(root, container.value), path);
}

function property(root: unknown, schema: Located, path: string): Located {
  let node = schema;
  for (const key of path.split(".")) {
    const { value, pointer } = node;
    if (!isObject(value) || !isObject(value.properties)) return { value: undefined, pointer };
    if (!Object.hasOwn(value.properties, key)) return { value: null, pointer: pointer + "/properties" };
    node = locate(root, value.properties[key], pointer + "/properties/" + segment(key));
  }
  return node;
}

/** 参照解決済み画面の1 Binding と呼び出し元が選んだ OpenAPI 文書を照合する。 */
export function checkApiBinding(screen: ApiContractScreen, id: string, api: unknown): ApiContractIssue[] {
  const base = "/screen/apiBindings/" + segment(id);
  const binding =
    screen.apiBindings && Object.hasOwn(screen.apiBindings, id) ? screen.apiBindings[id] : undefined;
  if (!binding) return [{ code: "unknown-binding", at: base, detail: id }];
  const operationId = binding.openapi?.operationId;
  const op = operationId && findOperation(api, operationId);
  if (!op || !isObject(api) || !isObject(api.paths)) {
    return [
      {
        code: "unknown-operation",
        at: base + "/openapi/operationId",
        apiAt: "/paths",
        detail: operationId ?? "",
      },
    ];
  }
  const item = api.paths[op.path];
  const raw = isObject(item) ? item[op.method.toLowerCase()] : undefined;
  if (!isObject(raw)) return [{ code: "unsupported", at: base, detail: op.path }];
  const issues: ApiContractIssue[] = [];
  const operation = "/paths/" + segment(op.path) + "/" + op.method.toLowerCase();
  const responsesAt = operation + "/responses";
  function compare(
    at: string,
    field: SourceField | undefined,
    type: string | undefined,
    required: boolean,
    apiAt: string,
  ) {
    if (!field || !family(field.type) || !family(type)) {
      issues.push({ code: "unsupported", at, apiAt, detail: type ?? "unknown schema" });
      return;
    }
    if (family(field.type) !== family(type)) {
      issues.push({
        code: "type-mismatch",
        at,
        apiAt: apiAt + "/type",
        detail: "screen=" + field.type + ", api=" + type,
      });
    }
    if (required && !field.required && field.default == null) {
      issues.push({ code: "optional-source", at, apiAt, detail: "required" });
    }
  }

  function request(
    part: "path" | "query" | "body",
    name: string,
    type: string | undefined,
    required: boolean,
    apiAt: string,
    requiredAt = apiAt,
  ) {
    const at = base + "/request/" + part + "/" + segment(name);
    const values = binding?.request?.[part];
    if (!values || !Object.hasOwn(values, name)) {
      if (required) issues.push({ code: "missing-required", at, apiAt: requiredAt, detail: name });
      return;
    }
    const expr = values[name];
    const match =
      typeof expr === "string" && /^\{(fields|screen\.route|screen\.query)\.([^{}.]+)\}$/.exec(expr);
    if (!match) {
      issues.push({ code: "unsupported", at, apiAt, detail: "request expression" });
      return;
    }
    const source =
      match[1] === "fields"
        ? screen.fields
        : match[1] === "screen.route"
          ? screen.params?.path
          : screen.params?.query;
    compare(
      at,
      source && Object.hasOwn(source, match[2]) ? source[match[2]] : undefined,
      type,
      required,
      apiAt,
    );
  }

  const params = new Map<string, Located>();
  for (const [list, pointer] of [
    [isObject(item) ? item.parameters : undefined, "/paths/" + segment(op.path)],
    [raw.parameters, operation],
  ] as const) {
    if (!Array.isArray(list)) continue;
    for (const [index, entry] of list.entries()) {
      const param = locate(api, entry, pointer + "/parameters/" + index);
      const v = param.value;
      if (!isObject(v) || typeof v.in !== "string" || typeof v.name !== "string") {
        issues.push({
          code: "unsupported",
          at: base + "/request",
          apiAt: param.pointer,
          detail: "parameter",
        });
      } else if (v.in === "query" || v.in === "path") {
        params.set(v.in + ":" + v.name, locate(api, v.schema, param.pointer + "/schema"));
      } else if (v.required === true) {
        issues.push({ code: "unsupported", at: base + "/request", apiAt: param.pointer, detail: v.in });
      }
    }
  }
  for (const param of op.parameters) {
    if (param.in === "path" || param.in === "query") {
      const node = params.get(param.in + ":" + param.name);
      request(
        param.in,
        param.name,
        schemaType(api, node?.value),
        param.required === true || param.in === "path",
        node?.pointer ?? operation,
      );
    }
  }
  for (const part of ["path", "query"] as const) {
    for (const name of Object.keys(binding.request?.[part] ?? {})) {
      if (!op.parameters.some((param) => param.in === part && param.name === name)) {
        issues.push({
          code: "missing-property",
          at: base + "/request/" + part + "/" + segment(name),
          apiAt: operation,
          detail: name,
        });
      }
    }
  }
  const container = locate(api, raw.requestBody, operation + "/requestBody");
  const schema = locatedJson(api, container);
  if (!binding.request?.body && isObject(container.value) && container.value.required === true) {
    issues.push({
      code: "missing-required",
      at: base + "/request/body",
      apiAt: container.pointer + "/required",
      detail: "body",
    });
  }
  const body = schema.value;
  if (!binding.request?.body && isObject(container.value) && container.value.required !== true) {
    // Optional body omitted.
  } else if (isObject(body) && isObject(body.properties)) {
    const required: unknown[] = Array.isArray(body.required) ? body.required : [];
    for (const name of new Set([
      ...Object.keys(body.properties),
      ...required.filter((v): v is string => typeof v === "string"),
    ])) {
      const node = locate(
        api,
        Object.hasOwn(body.properties, name) ? body.properties[name] : undefined,
        schema.pointer + "/properties/" + segment(name),
      );
      const index = required.indexOf(name);
      request(
        "body",
        name,
        schemaType(api, node.value),
        index >= 0,
        node.pointer,
        schema.pointer + "/required/" + index,
      );
    }
    for (const name of Object.keys(binding.request?.body ?? {})) {
      if (!Object.hasOwn(body.properties, name)) {
        issues.push({
          code: "missing-property",
          at: base + "/request/body/" + segment(name),
          apiAt: schema.pointer + "/properties",
          detail: name,
        });
      }
    }
  } else if (binding.request?.body || raw.requestBody) {
    issues.push({
      code: "unsupported",
      at: base + "/request/body",
      apiAt: schema.pointer,
      detail: "JSON object schema",
    });
  }

  const responses = isObject(raw.responses) ? raw.responses : {};
  const codes = Object.keys(responses);
  const responseFor = (code: string) =>
    locatedJson(api, locate(api, responses[code], responsesAt + "/" + segment(code)));
  const successes = codes.filter((code) => /^2(\d\d|XX)$/.test(code));
  for (const status of successes.length ? successes : [""]) {
    const response = status ? responseFor(status) : { value: undefined, pointer: responsesAt };
    for (const [target, path] of Object.entries(binding.response?.mapping ?? {})) {
      const at = base + "/response/mapping/" + segment(target);
      const node = property(api, response, path);
      const field = target.startsWith("fields.")
        ? screen.fields?.[target.slice(7)]
        : target.startsWith("data.")
          ? screen.data?.[target.slice(5)]?.schema
          : undefined;
      if (node.value === null)
        issues.push({ code: "missing-property", at, apiAt: node.pointer, detail: path });
      else compare(at, field, schemaType(api, node.value), false, node.pointer);
    }
  }

  function errors(event: ApiAction, location: string) {
    if (event.action?.apiCall !== id) return;
    const at = location + "/onError";
    const handled = new Set<string>();
    for (const [index, c] of (event.onError?.cases ?? []).entries()) {
      if (c.when?.status === undefined) continue;
      const code = String(c.when.status);
      const status = [code, code[0] + "XX", "default"].find((k) => codes.includes(k));
      if (!status) {
        issues.push({
          code: "undeclared-status",
          at: at + "/cases/" + index + "/when/status",
          apiAt: responsesAt,
          detail: code,
        });
      } else if (c.when.code !== undefined) {
        const node = property(api, responseFor(status), "code");
        const location = at + "/cases/" + index + "/when/code";
        const value = node.value;
        if (value === null)
          issues.push({ code: "missing-property", at: location, apiAt: node.pointer, detail: "code" });
        else if (!isObject(value) || typeof value.type !== "string")
          issues.push({ code: "unsupported", at: location, apiAt: node.pointer, detail: "error.code" });
        else if (value.type !== "string")
          issues.push({
            code: "type-mismatch",
            at: location,
            apiAt: node.pointer + "/type",
            detail: "error.code",
          });
        else if (Array.isArray(value.enum) && !value.enum.includes(c.when.code))
          issues.push({
            code: "undeclared-code",
            at: location,
            apiAt: node.pointer + "/enum",
            detail: c.when.code,
          });
      }
      if (c.to && c.when.code === undefined) handled.add(code);
    }
    if (!event.onError?.to) {
      for (const code of codes) {
        if (/^[45](\d\d|XX)$/.test(code) && !handled.has(code)) {
          issues.push({ code: "unhandled-status", at, apiAt: responsesAt + "/" + code, detail: code });
        }
      }
    }
  }
  for (const [key, event] of Object.entries(screen.events ?? {})) {
    const location = "/screen/events/" + segment(key);
    errors(event, location);
    event.branches?.forEach((branch, index) => errors(branch, location + "/branches/" + index));
  }
  return issues;
}
