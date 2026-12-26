import { roleLinks, roleDestination } from "./roles.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { compareContracts, routeGaps } from "./contracts.mjs";

import { load } from "./load.mjs";

test("admin migration reports changes at the original external contract path", () => {
  const { screens } = load();
  const byId = Object.fromEntries(screens.map((s) => [s.id, s]));
  assert.deepEqual(Object.keys(byId).sort(), [
    "audit-log",
    "notification-detail",
    "notification-edit",
    "notification-list",
    "role-detail",
    "role-list",
    "user-edit",
    "user-list",
  ]);
  assert.deepEqual(compareContracts(screens, [...screens].reverse()), []);
  const next = structuredClone(byId);
  next["audit-log"].design.images[0].mappings[0].regions[0].width = 0.5;
  delete next["user-edit"].accessControl;
  next["role-detail"].params.path.roleId.required = false;
  next["notification-list"].transitions.toNotificationDetail.to = "user-list";
  delete next["role-list"].ui.roleTable.bindings["rows.rowKey"];
  next["user-list"].apiBindings.listUsers.request.query.keyword = "{fields.role}";
  delete next["notification-edit"].apiBindings.updateNotification.request.body.title;
  delete next["notification-detail"];
  assert.deepEqual(compareContracts(screens, Object.values(next)), [
    "audit-log#/design/images/0/mappings/0/regions/0/width",
    "notification-detail#",
    "notification-edit#/apiBindings/updateNotification/request/body/title",
    "notification-list#/transitions/toNotificationDetail/to",
    "role-detail#/params/path/roleId/required",
    "role-list#/ui/roleTable/bindings/rows.rowKey",
    "user-edit#/accessControl",
    "user-list#/apiBindings/listUsers/request/query/keyword",
  ]);
});

test("optional route values cannot always supply mandatory OpenAPI path arguments", () => {
  const { screens, apis } = load();
  const gap = "notification-edit#/apiBindings/updateNotification/request/path/notificationId";
  assert.deepEqual(routeGaps(screens, apis), []);
  const edit = screens.find((s) => s.id === "notification-edit");
  assert.equal(edit.apiBindings.createNotification.request.path, undefined);
  edit.params.path.notificationId.required = false;
  assert.deepEqual(routeGaps(screens, apis), [gap]);
  const detail = screens.find((s) => s.id === "role-detail");
  detail.params.path.roleId.required = false;
  assert.deepEqual(routeGaps(screens, apis), [gap, "role-detail#/apiBindings/getRole/request/path/roleId"]);
  delete detail.apiBindings.getRole.request.path.roleId;
  assert.deepEqual(routeGaps(screens, apis), [gap, "role-detail#/apiBindings/getRole/request/path/roleId"]);
});

test("user table columns must be accounted for by the list response before switching", () => {
  const { screens, apis } = load();
  const screen = screens.find((s) => s.id === "user-list");
  const api = apis.find((a) => a.paths["/users"]);
  const operation = api.paths["/users"].get;
  assert.equal(operation.operationId, screen.apiBindings.listUsers.openapi.operationId);
  const deref = (schema) => (schema.$ref ? api.components.schemas[schema.$ref.split("/").at(-1)] : schema);
  const page = deref(operation.responses["200"].content["application/json"].schema);
  const row = deref(page.properties.data.items);
  const headers = screen.ui.userTable.bindings["header.value"].value;
  const missing = () => headers.map((h) => h.key).filter((key) => !Object.hasOwn(row.properties, key));
  assert.deepEqual(missing(), []);
  assert.deepEqual(row.properties.status.enum, ["active", "inactive"]);
  delete row.properties.status;
  assert.deepEqual(missing(), ["status"]);
});

test("admin migration isolates each of the nine #116 counterexamples", () => {
  const { screens } = load();
  const baseline = structuredClone(screens).reverse();
  assert.deepEqual(compareContracts(screens, baseline), []);
  const cases = [
    ["notification-list", "transitions/toNotificationDetail/to", "user-list"],
    ["user-edit", "design/images/0/mappings", "pop"],
    ["role-detail", "ui/permissionTable/bindings/rows.rowKey", undefined],
    ["user-list", "apiBindings/listUsers/request/query/role", undefined],
    ["role-list", "fields/keyword/validations/0/value", 51],
    ["user-edit", "fields/role/design", undefined],
    ["user-edit", "events/submit/onError/cases/0/when/status", 401],
    ["notification-edit", "events/save/branches", "reverse"],
    ["audit-log", "fields/dateFrom/type", "text"],
  ];
  for (const [id, path, replacement] of cases) {
    const next = structuredClone(baseline);
    const parts = path.split("/");
    const key = parts.pop();
    const parent = parts.reduce(
      (item, part) => item[part],
      next.find((s) => s.id === id),
    );
    assert.ok(Object.hasOwn(parent, key), path);
    if (replacement === undefined) delete parent[key];
    else if (replacement === "pop") parent[key].pop();
    else if (replacement === "reverse") parent[key].reverse();
    else parent[key] = replacement;
    const pointer = id + "#/" + path;
    const changes = compareContracts(screens, next);
    if (replacement === "reverse") {
      assert.ok(changes.includes(pointer + "/0/id"));
      assert.ok(changes.every((p) => p.startsWith(pointer + "/")));
    } else if (replacement === "pop") assert.deepEqual(changes, [pointer + "/" + parent[key].length]);
    else assert.deepEqual(changes, [pointer]);
  }
});

test("Role navigation keeps missing sources, undefined contracts and explicit empty sets distinct", () => {
  assert.equal(roleLinks(undefined).status, "unavailable");
  assert.equal(roleLinks({}).status, "undefined");
  assert.equal(roleLinks({ transitions: {} }).status, "none");
  assert.equal(roleLinks({ transitions: null }).status, "undefined");
  assert.equal(roleLinks({ transitions: [] }).status, "undefined");
  const { screens } = load();
  const list = screens.find((s) => s.id === "role-list");
  const detail = screens.find((s) => s.id === "role-detail");
  assert.deepEqual(roleLinks(list).links, [{ id: "toRoleDetail", trigger: "openRole", to: "role-detail" }]);
  assert.deepEqual(
    roleLinks(detail).links.map((link) => link.to),
    ["user-list", "role-list"],
  );
  assert.equal(roleDestination(list, detail, { selectedId: "" }), undefined);
  assert.equal(roleDestination(list, detail, { selectedId: "R/2" }).url, "/roles/R%2F2");
  detail.params.path.roleId.required = false;
  assert.equal(roleDestination(list, detail, { selectedId: "R2" }), undefined);
});
