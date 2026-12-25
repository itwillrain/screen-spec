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
    | "undeclared-status"
    | "unhandled-status";
  at: string;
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

function responseType(root: unknown, schema: unknown, path: string) {
  let node = deref(root, schema);
  for (const name of path.split(".")) {
    if (!isObject(node) || !isObject(node.properties)) return undefined;
    if (!Object.hasOwn(node.properties, name)) return null;
    node = deref(root, node.properties[name]);
  }
  return schemaType(root, node);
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
    return [{ code: "unknown-operation", at: base + "/openapi/operationId", detail: operationId ?? "" }];
  }
  const item = api.paths[op.path];
  const raw = isObject(item) ? item[op.method.toLowerCase()] : undefined;
  if (!isObject(raw)) return [{ code: "unsupported", at: base, detail: op.path }];
  const issues: ApiContractIssue[] = [];
  function compare(at: string, field: SourceField | undefined, type: string | undefined, required: boolean) {
    if (!field || !family(field.type) || !family(type)) {
      issues.push({ code: "unsupported", at, detail: type ?? "unknown schema" });
      return;
    }
    if (family(field.type) !== family(type)) {
      issues.push({ code: "type-mismatch", at, detail: "screen=" + field.type + ", api=" + type });
    }
    if (required && !field.required && field.default == null) {
      issues.push({ code: "optional-source", at, detail: "required" });
    }
  }

  function request(
    part: "path" | "query" | "body",
    name: string,
    type: string | undefined,
    required: boolean,
  ) {
    const at = base + "/request/" + part + "/" + segment(name);
    const values = binding?.request?.[part];
    if (!values || !Object.hasOwn(values, name)) {
      if (required) issues.push({ code: "missing-required", at, detail: name });
      return;
    }
    const expr = values[name];
    const match =
      typeof expr === "string" && /^\{(fields|screen\.route|screen\.query)\.([^{}.]+)\}$/.exec(expr);
    if (!match) {
      issues.push({ code: "unsupported", at, detail: "request expression" });
      return;
    }
    const source =
      match[1] === "fields"
        ? screen.fields
        : match[1] === "screen.route"
          ? screen.params?.path
          : screen.params?.query;
    compare(at, source && Object.hasOwn(source, match[2]) ? source[match[2]] : undefined, type, required);
  }

  for (const param of op.parameters) {
    if (param.in === "path" || param.in === "query") {
      request(param.in, param.name, param.type, param.required === true || param.in === "path");
    }
  }
  for (const part of ["path", "query"] as const) {
    for (const name of Object.keys(binding.request?.[part] ?? {})) {
      if (!op.parameters.some((param) => param.in === part && param.name === name)) {
        issues.push({
          code: "missing-property",
          at: base + "/request/" + part + "/" + segment(name),
          detail: name,
        });
      }
    }
  }
  const container = deref(api, raw.requestBody);
  const body = deref(api, jsonSchema(api, container));
  if (!binding.request?.body && isObject(container) && container.required !== true) {
    // 省略可能なリクエスト本体を丸ごと省く場合は内部の必須項目を検査しない。
  } else if (isObject(body) && isObject(body.properties)) {
    const required = new Set(Array.isArray(body.required) ? body.required : []);
    for (const name of Object.keys(body.properties)) {
      request("body", name, schemaType(api, body.properties[name]), required.has(name));
    }
    for (const name of Object.keys(binding.request?.body ?? {})) {
      if (!Object.hasOwn(body.properties, name)) {
        issues.push({ code: "missing-property", at: base + "/request/body/" + segment(name), detail: name });
      }
    }
  } else if (binding.request?.body || raw.requestBody) {
    issues.push({ code: "unsupported", at: base + "/request/body", detail: "JSON object schema" });
  }

  const responses = isObject(raw.responses) ? raw.responses : {};
  const codes = Object.keys(responses);
  const success = codes.find((code) => /^2(\d\d|XX)$/.test(code));
  const response = success && jsonSchema(api, responses[success]);
  for (const [target, path] of Object.entries(binding.response?.mapping ?? {})) {
    const at = base + "/response/mapping/" + segment(target);
    const type = responseType(api, response, path);
    const field = target.startsWith("fields.")
      ? screen.fields?.[target.slice(7)]
      : target.startsWith("data.")
        ? screen.data?.[target.slice(5)]?.schema
        : undefined;
    if (type === null) issues.push({ code: "missing-property", at, detail: path });
    else compare(at, field, type, false);
  }

  function errors(event: ApiAction, location: string) {
    if (event.action?.apiCall !== id) return;
    const at = location + "/onError";
    const handled = new Set<string>();
    for (const [index, c] of (event.onError?.cases ?? []).entries()) {
      if (c.when?.status === undefined) continue;
      const code = String(c.when.status);
      if (!codes.includes(code) && !codes.includes(code[0] + "XX") && !codes.includes("default")) {
        issues.push({ code: "undeclared-status", at: at + "/cases/" + index + "/when/status", detail: code });
      }
      if (c.to && c.when.code === undefined) handled.add(code);
    }
    if (!event.onError?.to) {
      for (const code of codes) {
        if (/^[45](\d\d|XX)$/.test(code) && !handled.has(code)) {
          issues.push({ code: "unhandled-status", at, detail: code });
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
