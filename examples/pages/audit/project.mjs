import { readFileSync } from "node:fs";
import { parseYaml } from "@screen-spec/core";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const specRef = "../../openapi/users.yaml";
const route = "/audit-logs";

// The DSL owns operations and data. Use the bound OpenAPI parameter for the date widget.
export function auditDocument(ir, operation = parseYaml(read(specRef)).paths[route].get) {
  if (ir.name !== "AuditLog") throw Error("Wrong audit source");
  const views = new Map(ir.views.map((v) => [v.id, v]));
  const actions = new Map(ir.actions.map((a) => [a.name, a]));
  const fetch = actions.get("fetchLogs").call;
  const api = operation.operationId;
  if (fetch.api !== "Audit." + api) throw Error("Wrong audit operation");
  const params = new Map(operation.parameters.filter((p) => p.in === "query").map((p) => [p.name, p.schema]));
  const date = params.get("dateFrom");
  if (date?.type !== "string" || date.format !== "date") throw Error("Expected audit dateFrom format date");
  const fields = {};
  const query = {};
  for (const [index, field] of ["actor", "dateFrom"].entries()) {
    const view = views.get(field);
    const [op, path] = fetch.args[index];
    if (!params.has(field) || op !== "get" || path.join(".") !== view.bind.join("."))
      throw Error("Wrong audit binding: " + field);
    fields[field] = { label: view.label, type: field === "dateFrom" ? date.format : view.kind };
    query[field] = "{fields." + field + "}";
  }
  if (fetch.args[2][1].join(".") !== "page" || params.get("page")?.default !== 1)
    throw Error("Wrong audit page");
  query.page = "{event.page}";
  fields.actor.placeholder = "氏名またはID";
  const events = {};
  function event(button, trigger, target) {
    const id = views.get(button).click.name;
    const {
      from: [from],
      start,
    } = actions.get(id);
    const request = start.effects.some(([kind, e]) => kind === "run" && e.name === "fetchLogs");
    events[id] = {
      trigger,
      from,
      to: request ? fetch.pending : start.to,
      ...(target && { target }),
      ...(request && { action: { apiCall: api } }),
    };
    return id;
  }
  event("loadedButton", "dataLoaded");
  fields.searchButton = {
    type: "button",
    text: views.get("searchButton").label,
    label: "検索ボタン",
    eventId: event("searchButton", "submit", "searchButton"),
  };
  function component(name, bindings, handlers) {
    return {
      component: { $ref: "../../components/ui.yaml#/components/ui/" + name },
      bindings,
      ...(handlers && { events: handlers }),
    };
  }
  const rows = views.get("row");
  const loading = { source: "api." + api + ".loading" };
  const source = (key) => ({ source: "data." + views.get(key).value[1][0] });
  const rowsName = rows.bind[0];
  const sidebar = event("navigationButton", { component: "adminSidebar", event: "navigate" });
  const ui = {
    appHeader: component(
      "AppHeader",
      { "currentUserName.text": { value: "山田 太郎" }, "notifications.value": { value: 3 } },
      { logout: event("logoutButton", { component: "appHeader", event: "logout" }) },
    ),
    adminSidebar: component(
      "AdminSidebar",
      { "navigationItems.activeItem": { value: "audit" } },
      { navigate: sidebar },
    ),
    auditTable: component(
      "DataTable",
      {
        "rows.value": { source: "data." + rowsName },
        "header.value": { value: rows.children.map((v) => ({ key: v.value[1][1], label: v.label })) },
        "rows.rowKey": { value: rows.keys[0][1] },
        "rows.loading": loading,
        "emptyState.text": { value: views.get("empty").label },
      },
      { sortChange: event("sortButton", { component: "auditTable", event: "sortChange" }) },
    ),
    auditPagination: component(
      "Pagination",
      {
        "summary.value.currentPage": source("currentPage"),
        "summary.value.pageSize": source("pageSize"),
        "summary.value.totalCount": source("totalCount"),
        "pageNumbers.loading": loading,
        "pageSizeSelector.visible": { value: false },
      },
      { pageChange: event("pageButton", { component: "auditPagination", event: "pageChange" }) },
    ),
    appFooter: component("AppFooter", { "copyright.text": { value: "© 2026 Example Inc." } }),
  };
  const data = {
    [rowsName]: { description: "監査ログ行", schema: { type: "array", items: { type: "object" } } },
  };
  for (const id of ["totalCount", "currentPage", "pageSize"]) {
    const v = views.get(id);
    data[v.value[1][0]] = { description: v.label, schema: { type: "integer" } };
  }
  const mapping = {};
  for (const [effect, [name], [op, [root, key]]] of fetch.success.effects) {
    if (effect !== "set" || op !== "get" || root !== "result" || !Object.hasOwn(data, name))
      throw Error("Invalid audit mapping");
    mapping["data." + name] = key;
  }
  const titles = { loading: "読み込み中", loaded: "表示中" };
  const states = Object.fromEntries(
    ir.states.map((state) => [
      state,
      { name: titles[state], ...(state === ir.initial && { initial: true }) },
    ]),
  );
  return {
    specVersion: "0.1",
    screen: {
      id: "audit-log",
      name: ir.title,
      group: "監査・ログ",
      route,
      ...JSON.parse(read("log.design.json")),
      fields,
      events,
      ui,
      data,
      states,
      transitions: { toUserList: { to: "user-list", trigger: sidebar } },
      apiBindings: {
        [api]: { openapi: { operationId: api, specRef }, request: { query }, response: { mapping } },
      },
    },
  };
}
